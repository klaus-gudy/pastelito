import {
  BookText,
  ClipboardList,
  Gauge,
  HandCoins,
  LayoutDashboard,
  LifeBuoy,
  Package,
  PiggyBank,
  Receipt,
  ShoppingBag,
  ShoppingCart,
  Users,
  type LucideIcon,
} from "lucide-react"

export type NavItem = {
  title: string
  href: string
  icon: LucideIcon
  /** The question this section answers. */
  question: string
}

export const overviewItem: NavItem = {
  title: "Overview",
  href: "/",
  icon: LayoutDashboard,
  question: "How much money is in cash, unsold stock, and customer debts?",
}

export const healthItem: NavItem = {
  title: "Business health",
  href: "/health",
  icon: Gauge,
  question: "Is the business doing as well as it should?",
}

/** Admins only: open someone's account read-only to help them. */
export const supportItem: NavItem = {
  title: "Support access",
  href: "/admin",
  icon: LifeBuoy,
  question: "Whose account do I need to look at to help them?",
}

export const navGroups: { label: string; items: NavItem[] }[] = [
  {
    label: "Sell",
    items: [
      {
        title: "Sales",
        href: "/sales",
        icon: ShoppingCart,
        question: "What did I sell, to whom, and for how much?",
      },
      {
        title: "Preorders",
        href: "/preorders",
        icon: ClipboardList,
        question:
          "Who is waiting, what did they order, and have they paid a deposit?",
      },
      {
        title: "Customers",
        href: "/customers",
        icon: Users,
        question: "Who buys from me, what do they buy, and who comes back?",
      },
    ],
  },
  {
    label: "Stock",
    items: [
      {
        title: "Products",
        href: "/products",
        icon: Package,
        question:
          "Which products and sizes sell most, and what should I restock?",
      },
      {
        title: "Purchases",
        href: "/purchases",
        icon: ShoppingBag,
        question: "What did I buy, when, from whom, and at what cost?",
      },
    ],
  },
  {
    label: "Money",
    items: [
      {
        title: "Profit",
        href: "/profit",
        icon: PiggyBank,
        question: "After paying for the stock, how much did each sale earn?",
      },
      {
        title: "Expenses",
        href: "/expenses",
        icon: Receipt,
        question: "What does running the shop cost, and what is left after?",
      },
      {
        title: "Capital",
        href: "/capital",
        icon: HandCoins,
        question:
          "Who contributed money, was it repayable, and how much remains owed?",
      },
      {
        title: "Cash ledger",
        href: "/ledger",
        icon: BookText,
        question:
          "What moved cash, when, and what was the balance after each movement?",
      },
    ],
  },
]

const allItems = [
  overviewItem,
  healthItem,
  ...navGroups.flatMap((group) => group.items),
  supportItem,
]

export function findNavItem(href: string) {
  return allItems.find((item) => item.href === href)
}

/** The nav item for a pathname, including pages nested under it. */
export function activeNavItem(pathname: string) {
  return (
    [healthItem, ...navGroups.flatMap((group) => group.items), supportItem]
      .find(
        (item) =>
          pathname === item.href || pathname.startsWith(`${item.href}/`)
      ) ?? (pathname === overviewItem.href ? overviewItem : undefined)
  )
}
