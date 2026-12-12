"use server"

import { revalidatePath } from "next/cache"

import { requireEditor, requireUser, VERIFY_TO_SAVE } from "@/lib/current-user"
import { dayToDate, formatDate } from "@/lib/dates"
import { withDbErrors } from "@/lib/db-errors"
import { formatCount, formatMoney } from "@/lib/format"
import { Prisma } from "@/lib/generated/prisma/client"
import {
  cancelSale,
  completeSale,
  deletePayment,
  deleteSale,
  LedgerError,
  recordCompletedSale,
  recordPayment,
  recordPreorder,
  recordSaleReturn,
  updatePayment,
} from "@/lib/ledger"
import { prisma } from "@/lib/prisma"
import { issuesByPath } from "@/lib/validations/common"
import {
  deliverySchema,
  salePaymentSchema,
  saleReturnSchema,
  saleSchema,
} from "@/lib/validations/sale"

export type SaleFormState =
  | {
      errors?: Record<string, string[]>
      success?: boolean
      message?: string
    }
  | undefined

function parseItems(raw: FormDataEntryValue | null) {
  try {
    const items = JSON.parse(String(raw ?? "[]"))
    return Array.isArray(items) ? items : []
  } catch {
    return []
  }
}

/**
 * Validates a sale or preorder form and checks its products still exist.
 * Returns the parsed sale, or the form state to send back.
 */
async function parseSaleForm(userId: string, formData: FormData) {
  const parsed = saleSchema.safeParse({
    customerId: String(formData.get("customerId") ?? ""),
    date: String(formData.get("date") ?? ""),
    discount: String(formData.get("discount") ?? ""),
    amountPaid: String(formData.get("amountPaid") ?? ""),
    method: String(formData.get("method") ?? ""),
    note: String(formData.get("note") ?? ""),
    items: parseItems(formData.get("items")),
  })
  if (!parsed.success) return { state: { errors: issuesByPath(parsed.error) } }

  const { items } = parsed.data
  const products = await prisma.product.findMany({
    where: {
      userId,
      active: true,
      id: { in: items.map((item) => item.productId) },
    },
    select: { id: true },
  })
  const known = new Set(products.map((product) => product.id))
  const missing = items.flatMap((item, index) =>
    known.has(item.productId)
      ? []
      : [[`items.${index}.productId`, ["That product is no longer available."]]]
  )
  if (missing.length > 0) return { state: { errors: Object.fromEntries(missing) } }
  return { sale: parsed.data }
}

export async function createSale(
  _state: SaleFormState,
  formData: FormData
): Promise<SaleFormState> {
  return withDbErrors<SaleFormState>(async () => {
    const user = await requireEditor()

    const { sale: parsed, state } = await parseSaleForm(user.id, formData)
    if (!parsed) return state
    if (!user.verified) return { message: VERIFY_TO_SAVE }

    const { items, customerId, discount, amountPaid, method, ...rest } = parsed
    try {
      const sale = await recordCompletedSale(user.id, {
        ...rest,
        customerId,
        date: dayToDate(rest.date),
        discount: discount ?? 0,
        items,
        payment: amountPaid ? { amount: amountPaid, method } : null,
      })

      revalidatePath("/sales")
      revalidatePath("/products")
      revalidatePath("/customers", "layout")
      const owed = sale.total.sub(amountPaid ?? 0)
      return {
        success: true,
        message: owed.gt(0)
          ? `Sale recorded: ${formatMoney(sale.total)}, ${formatMoney(owed)} still owed.`
          : `Sale recorded: ${formatMoney(sale.total)}.`,
      }
    } catch (error) {
      if (error instanceof LedgerError) return { message: error.message }
      throw error
    }
  })
}

export async function createPreorder(
  _state: SaleFormState,
  formData: FormData
): Promise<SaleFormState> {
  return withDbErrors<SaleFormState>(async () => {
    const user = await requireEditor()

    const { sale: parsed, state } = await parseSaleForm(user.id, formData)
    if (!parsed) return state
    const { items, customerId, discount, amountPaid, method, ...rest } = parsed
    if (!customerId) {
      return { errors: { customerId: ["A preorder needs a customer."] } }
    }
    if (!user.verified) return { message: VERIFY_TO_SAVE }

    try {
      const preorder = await recordPreorder(user.id, {
        ...rest,
        customerId,
        date: dayToDate(rest.date),
        discount: discount ?? 0,
        items,
        deposit: amountPaid ? { amount: amountPaid, method } : null,
      })

      revalidatePath("/preorders")
      revalidatePath("/customers", "layout")
      return {
        success: true,
        message: amountPaid
          ? `Preorder recorded: ${formatMoney(preorder.total)}, ${formatMoney(amountPaid)} deposit.`
          : `Preorder recorded: ${formatMoney(preorder.total)}.`,
      }
    } catch (error) {
      if (error instanceof LedgerError) return { message: error.message }
      throw error
    }
  })
}

export type WaitingPreorder = {
  id: string
  customer: string
  /** "4 Oct 2026" */
  date: string
  items: { productId: string; label: string; quantity: number }[]
  /** Pre-formatted deposit paid, or null when nothing was paid. */
  deposit: string | null
  /** Pre-formatted unpaid amount, or null when paid in full. */
  balance: string | null
  /** Unpaid amount in whole shillings; pre-fills the amount collected. */
  balanceAmount: number
}

/**
 * A customer's preorders still waiting, oldest first. The sale form uses it to
 * warn before a sale is recorded for what should be a delivery.
 */
export async function waitingPreorders(
  customerId: string
): Promise<WaitingPreorder[]> {
  // Only reads, so it works during a support view too.
  const user = await requireUser()
  const preorders = await prisma.sale.findMany({
    where: { userId: user.id, customerId, status: "PREORDER" },
    include: {
      customer: { select: { name: true } },
      payments: { select: { amount: true } },
      items: { include: { product: { select: { name: true, sizeMl: true } } } },
    },
    orderBy: [{ date: "asc" }, { id: "asc" }],
  })
  return preorders.map((preorder) => {
    const paid = preorder.payments.reduce(
      (sum, payment) => sum.add(payment.amount),
      new Prisma.Decimal(0)
    )
    const balance = preorder.total.sub(paid)
    return {
      id: preorder.id,
      customer: preorder.customer?.name ?? "Unknown customer",
      date: formatDate(preorder.date),
      items: preorder.items.map((item) => ({
        productId: item.productId,
        label: `${item.product.name} ${formatCount(item.product.sizeMl)} ml`,
        quantity: item.quantity,
      })),
      deposit: paid.gt(0) ? formatMoney(paid) : null,
      balance: balance.gt(0) ? formatMoney(balance) : null,
      balanceAmount: balance.toNumber(),
    }
  })
}

/**
 * Hands a preorder over: takes its stock and moves it to sales on the delivery
 * day, collecting any payment made on the spot.
 */
export async function deliverPreorder(
  _state: SaleFormState,
  formData: FormData
): Promise<SaleFormState> {
  return withDbErrors<SaleFormState>(async () => {
    const user = await requireEditor()

    const parsed = deliverySchema.safeParse({
      date: String(formData.get("date") ?? ""),
      amount: String(formData.get("amount") ?? ""),
      method: String(formData.get("method") ?? ""),
    })
    if (!parsed.success) return { errors: issuesByPath(parsed.error) }
    if (!user.verified) return { message: VERIFY_TO_SAVE }

    const { date, amount, method } = parsed.data
    let sale
    try {
      sale = await completeSale(user.id, String(formData.get("saleId") ?? ""), {
        date: dayToDate(date),
        payment: amount ? { amount, method } : null,
      })
    } catch (error) {
      if (error instanceof LedgerError) return { message: error.message }
      throw error
    }

    revalidatePath("/preorders")
    revalidatePath("/sales")
    revalidatePath("/products")
    revalidatePath("/customers", "layout")
    const paid = await prisma.payment.aggregate({
      where: { saleId: sale.id },
      _sum: { amount: true },
    })
    const owed = sale.total.sub(paid._sum.amount ?? 0)
    return {
      success: true,
      message: owed.gt(0)
        ? `Delivered and moved to sales; ${formatMoney(owed)} still owed.`
        : "Delivered and moved to sales.",
    }
  })
}

export async function cancelPreorder(saleId: string): Promise<SaleFormState> {
  return withDbErrors<SaleFormState>(async () => {
    const user = await requireEditor()
    if (!user.verified) return { message: VERIFY_TO_SAVE }

    try {
      await cancelSale(user.id, saleId)
    } catch (error) {
      if (error instanceof LedgerError) return { message: error.message }
      throw error
    }

    revalidatePath("/preorders")
    revalidatePath("/customers", "layout")
    return { success: true, message: "Preorder cancelled." }
  })
}

export async function recordSalePayment(
  _state: SaleFormState,
  formData: FormData
): Promise<SaleFormState> {
  return withDbErrors<SaleFormState>(async () => {
    const user = await requireEditor()

    const parsed = salePaymentSchema.safeParse({
      amount: String(formData.get("amount") ?? ""),
      method: String(formData.get("method") ?? ""),
      date: String(formData.get("date") ?? ""),
      note: String(formData.get("note") ?? ""),
    })
    if (!parsed.success) return { errors: issuesByPath(parsed.error) }
    if (!user.verified) return { message: VERIFY_TO_SAVE }

    const { amount, method, date, note } = parsed.data
    try {
      await recordPayment(user.id, String(formData.get("saleId") ?? ""), {
        amount,
        method,
        paidAt: dayToDate(date),
        note: note ?? undefined,
      })
    } catch (error) {
      if (error instanceof LedgerError) return { message: error.message }
      throw error
    }

    revalidatePath("/sales")
    revalidatePath("/preorders")
    revalidatePath("/customers", "layout")
    return {
      success: true,
      message: `Payment of ${formatMoney(amount)} recorded.`,
    }
  })
}

/** Takes items back from a completed sale and refunds what's due. */
export async function returnSaleItems(
  _state: SaleFormState,
  formData: FormData
): Promise<SaleFormState> {
  return withDbErrors<SaleFormState>(async () => {
    const user = await requireEditor()
    const saleId = String(formData.get("saleId") ?? "")
    const parsed = saleReturnSchema.safeParse({
      items: parseItems(formData.get("items")),
      date: String(formData.get("date") ?? ""),
      method: String(formData.get("method") ?? ""),
      note: String(formData.get("note") ?? ""),
    })
    if (!parsed.success) return { errors: issuesByPath(parsed.error) }
    if (!user.verified) return { message: VERIFY_TO_SAVE }

    let result
    try {
      result = await recordSaleReturn(user.id, saleId, {
        ...parsed.data,
        date: dayToDate(parsed.data.date),
      })
    } catch (error) {
      if (error instanceof LedgerError) return { message: error.message }
      throw error
    }

    revalidateSales()
    const units = parsed.data.items.reduce((sum, item) => sum + item.quantity, 0)
    const back = `${units} ${units === 1 ? "item" : "items"} returned to stock`
    return {
      success: true,
      message:
        result.refund > 0
          ? `${back}. Refund ${formatMoney(result.refund)} to the customer.`
          : result.credit > 0
            ? `${back}. ${formatMoney(result.credit)} taken off what the customer owes.`
            : `${back}.`,
    }
  })
}

export type DeleteSaleResult = { success?: boolean; message: string }

// Sales move stock, debts, profit and cash.
function revalidateSales() {
  revalidatePath("/sales")
  revalidatePath("/products")
  revalidatePath("/preorders")
  // Each customer's own page too.
  revalidatePath("/customers", "layout")
}

/** Removes a completed sale recorded by mistake. */
export async function removeSale(id: string): Promise<DeleteSaleResult> {
  return withDbErrors<DeleteSaleResult>(async () => {
    const user = await requireEditor()
    if (!user.verified) return { message: VERIFY_TO_SAVE }

    try {
      await deleteSale(user.id, id)
    } catch (error) {
      if (error instanceof LedgerError) return { message: error.message }
      throw error
    }

    revalidateSales()
    return {
      success: true,
      message: "Sale deleted. Its items are back in stock.",
    }
  })
}

/** Corrects the amount, method, date or note of a payment. */
export async function editSalePayment(
  _state: SaleFormState,
  formData: FormData
): Promise<SaleFormState> {
  return withDbErrors<SaleFormState>(async () => {
    const user = await requireEditor()
    const paymentId = String(formData.get("paymentId") ?? "")
    const parsed = salePaymentSchema.safeParse({
      amount: String(formData.get("amount") ?? ""),
      method: String(formData.get("method") ?? ""),
      date: String(formData.get("date") ?? ""),
      note: String(formData.get("note") ?? ""),
    })
    if (!parsed.success) return { errors: issuesByPath(parsed.error) }
    if (!user.verified) return { message: VERIFY_TO_SAVE }

    try {
      await updatePayment(user.id, paymentId, {
        amount: parsed.data.amount,
        method: parsed.data.method,
        paidAt: dayToDate(parsed.data.date),
        note: parsed.data.note,
      })
    } catch (error) {
      if (error instanceof LedgerError) {
        return { errors: { amount: [error.message] } }
      }
      throw error
    }

    revalidateSales()
    return { success: true, message: "Payment updated." }
  })
}

export async function removeSalePayment(id: string): Promise<DeleteSaleResult> {
  return withDbErrors<DeleteSaleResult>(async () => {
    const user = await requireEditor()
    if (!user.verified) return { message: VERIFY_TO_SAVE }

    let payment
    try {
      payment = await deletePayment(user.id, id)
    } catch (error) {
      if (error instanceof LedgerError) return { message: error.message }
      throw error
    }

    revalidateSales()
    return {
      success: true,
      message: `Payment of ${formatMoney(payment.amount)} deleted.`,
    }
  })
}
