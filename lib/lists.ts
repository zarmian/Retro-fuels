// The simple lists managed under Settings, Rates and lists.
export type ListField = {
  name: string
  label: string
  required?: boolean
  mono?: boolean
  options?: { value: string; label: string }[]
}
export type ListConfig = {
  table: string; title: string; one: string; fields: ListField[]; order: string
  only?: { column: string; value: boolean } // rows shown and managed here
  note?: string
}

export const LISTS: Record<string, ListConfig> = {
  tankers: {
    table: 'tankers', title: 'Tankers', one: 'tanker', order: 'registration',
    fields: [
      { name: 'registration', label: 'Registration', required: true, mono: true },
      { name: 'notes', label: 'Notes' },
    ],
  },
  products: {
    table: 'products', title: 'Products', one: 'product', order: 'code',
    fields: [{ name: 'code', label: 'Code', required: true, mono: true }],
  },
  origins: {
    table: 'origins', title: 'Origins', one: 'origin', order: 'name',
    fields: [{ name: 'name', label: 'Name', required: true }],
  },
  destinations: {
    table: 'destinations', title: 'Destinations', one: 'destination', order: 'name',
    fields: [{ name: 'name', label: 'Name', required: true }],
  },
  categories: {
    table: 'accounts', title: 'Categories', one: 'category', order: 'name', only: { column: 'system', value: false },
    note: 'What money in or out of a bank or cash account is for: salary, loans, pumps, expenses and so on. Customers, vendors and banks have their own ledgers and are not listed here.',
    fields: [
      { name: 'name', label: 'Name', required: true },
      { name: 'section', label: 'Main sheet heading' },
      {
        name: 'type', label: 'Kind', required: true, options: [
          { value: 'expense', label: 'Expense' },
          { value: 'income', label: 'Income' },
          { value: 'asset', label: 'Owned or owed to Retro (asset)' },
          { value: 'liability', label: 'Owed by Retro (liability)' },
          { value: 'equity', label: "Owner's capital or withdrawals" },
        ],
      },
    ],
  },
  'bank-accounts': {
    table: 'bank_accounts', title: 'Bank accounts', one: 'bank account', order: 'code',
    fields: [
      { name: 'code', label: 'Code', required: true, mono: true },
      { name: 'bank', label: 'Bank' },
      { name: 'account_title', label: 'Account title' },
      { name: 'kind', label: 'Kind', required: true, options: [{ value: 'bank', label: 'Bank' }, { value: 'cash', label: 'Cash' }] },
      { name: 'notes', label: 'Notes' },
    ],
  },
}

// Freight settings (handover 6.2 and 6.3). The two methods are kept apart.
export const RATE_KEYS: Record<'customer' | 'vendor', { key: string; label: string }[]> = {
  customer: [
    { key: 'sales_tax', label: 'Sales tax on freight' },
    { key: 'commission', label: 'Commission' },
    { key: 'wht', label: 'Withholding tax' },
    { key: 'port_expenses', label: 'Port expenses' },
  ],
  vendor: [
    { key: 'sales_tax', label: 'Sales tax on freight' },
    { key: 'wht', label: 'Withholding tax' },
    { key: 'sales_tax_share', label: 'Sales tax share (STN)' },
    { key: 'port_expenses', label: 'Port expenses' },
  ],
}

export const RATE_BASES: { value: string; label: string }[] = [
  { value: 'freight', label: 'Freight' },
  { value: 'freight_plus_sales_tax', label: 'Freight + sales tax' },
  { value: 'sales_tax', label: 'Sales tax' },
  { value: 'per_trip', label: 'Per trip' },
]
