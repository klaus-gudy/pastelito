"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { requireEditor, VERIFY_TO_SAVE } from "@/lib/current-user"
import { dayToDate } from "@/lib/dates"
import { withDbErrors } from "@/lib/db-errors"
import { formatMoney } from "@/lib/format"
import { Prisma } from "@/lib/generated/prisma/client"
import type { PaymentMethod } from "@/lib/generated/prisma/client"
import { postCash, replaceCash, reverseCash } from "@/lib/journal"
import { expenseCategoryLabel } from "@/lib/labels"
import { LedgerError, serializable } from "@/lib/ledger"
import { businessSummary } from "@/lib/reports"
import { expenseSchema } from "@/lib/validations/expense"

export type ExpenseFormState =
  | {
      errors?: Partial<Record<string, string[]>>
      values?: Record<string, string>
      success?: boolean
      message?: string
    }
  | undefined

const fields = ["category", "amount", "method", "date", "description"] as const

const read = (formData: FormData, names: readonly string[]) =>
  Object.fromEntries(
    names.map((name) => [name, String(formData.get(name) ?? "")])
  )

/** An expense as a movement for the cash journal. */
const expenseMovement = (expense: {
  id: string
  category: string
  amount: Prisma.Decimal
  method: PaymentMethod
  date: Date
  description: string | null
}) => ({
  kind: "EXPENSE" as const,
  amount: expense.amount,
  occurredAt: expense.date,
  method: expense.method,
  refType: "EXPENSE" as const,
  refId: expense.id,
  description: `${expenseCategoryLabel(expense.category)} expense${
    expense.description ? `: ${expense.description}` : ""
  }`,
})

/** Why spending `amount` more is refused, or null when cash covers it. */
function cashShortfall(cash: Prisma.Decimal, amount: Prisma.Decimal) {
  if (amount.lte(cash)) return null
  return cash.gt(0)
    ? `You only have ${formatMoney(cash)} in cash.`
    : "You have no cash to pay with. Add capital first."
}

export async function createExpense(
  _state: ExpenseFormState,
  formData: FormData
): Promise<ExpenseFormState> {
  return withDbErrors<ExpenseFormState>(async () => {
    const user = await requireEditor()
    const values = read(formData, fields)

    const parsed = expenseSchema.safeParse(values)
    if (!parsed.success) {
      return { errors: z.flattenError(parsed.error).fieldErrors, values }
    }
    if (!user.verified) return { message: VERIFY_TO_SAVE, values }

    // Expenses are paid from cash, so cash can never go below zero.
    // Serializable, so two expenses can't both spend the same cash.
    const result = await serializable(async (tx) => {
      const amount = new Prisma.Decimal(parsed.data.amount)
      const { cash } = await businessSummary(user.id, tx)
      const shortfall = cashShortfall(cash, amount)
      if (shortfall) return { errors: { amount: [shortfall] } }

      const expense = await tx.expense.create({
        data: {
          userId: user.id,
          category: parsed.data.category,
          amount,
          method: parsed.data.method,
          date: dayToDate(parsed.data.date),
          description: parsed.data.description,
        },
      })
      await postCash(tx, user.id, expenseMovement(expense))
      return {
        success: true,
        message: `${expenseCategoryLabel(parsed.data.category)} expense of ${formatMoney(amount)} recorded.`,
      }
    }).catch((error): NonNullable<ExpenseFormState> => {
      if (error instanceof LedgerError) return { message: error.message }
      throw error
    })

    if (result.success) revalidatePath("/expenses")
    return { ...result, values }
  })
}

/** Corrects an expense. Raising it must not take cash below zero. */
export async function updateExpense(
  _state: ExpenseFormState,
  formData: FormData
): Promise<ExpenseFormState> {
  return withDbErrors<ExpenseFormState>(async () => {
    const user = await requireEditor()
    const values = read(formData, ["id", ...fields])

    const parsed = expenseSchema.safeParse(values)
    if (!parsed.success) {
      return { errors: z.flattenError(parsed.error).fieldErrors, values }
    }
    if (!user.verified) return { message: VERIFY_TO_SAVE, values }

    const result = await serializable(async (tx) => {
      const expense = await tx.expense.findFirst({
        where: { id: values.id, userId: user.id },
      })
      if (!expense) return { message: "That expense no longer exists." }

      const amount = new Prisma.Decimal(parsed.data.amount)
      // Only spending more than before can push cash below zero.
      const extra = amount.sub(expense.amount)
      if (extra.gt(0)) {
        const { cash } = await businessSummary(user.id, tx)
        if (extra.gt(cash)) {
          return {
            errors: {
              amount: [
                `That would take your cash below zero. You have ${formatMoney(cash)}, so this can be at most ${formatMoney(expense.amount.add(Prisma.Decimal.max(cash, 0)))}.`,
              ],
            },
          }
        }
      }

      const saved = await tx.expense.update({
        where: { id: expense.id },
        data: {
          category: parsed.data.category,
          amount,
          method: parsed.data.method,
          date: dayToDate(parsed.data.date),
          description: parsed.data.description,
        },
      })
      await replaceCash(tx, user.id, expenseMovement(saved), "expense edited")
      return { success: true, message: "Expense updated." }
    }).catch((error): NonNullable<ExpenseFormState> => {
      if (error instanceof LedgerError) return { message: error.message }
      throw error
    })

    if (result.success) revalidatePath("/expenses")
    return { ...result, values }
  })
}

export type DeleteExpenseResult = { success?: boolean; message: string }

/** Removes an expense recorded by mistake; its money returns to cash. */
export async function deleteExpense(id: string): Promise<DeleteExpenseResult> {
  return withDbErrors<DeleteExpenseResult>(async () => {
    const user = await requireEditor()
    if (!user.verified) return { message: VERIFY_TO_SAVE }

    // Serializable, like every write to the cash journal.
    const result = await serializable(async (tx) => {
      const expense = await tx.expense.findFirst({
        where: { id, userId: user.id },
        select: { id: true, category: true, amount: true },
      })
      if (!expense) return { message: "That expense no longer exists." }

      await tx.expense.delete({ where: { id: expense.id } })
      await reverseCash(
        tx,
        user.id,
        { refType: "EXPENSE", refId: expense.id },
        "expense deleted"
      )
      return {
        success: true,
        message: `${expenseCategoryLabel(expense.category)} expense of ${formatMoney(expense.amount)} deleted.`,
      }
    }).catch((error): DeleteExpenseResult => {
      if (error instanceof LedgerError) return { message: error.message }
      throw error
    })

    if (result.success) revalidatePath("/expenses")
    return result
  })
}
