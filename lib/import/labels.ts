export const KIND_LABEL: Record<string, string> = {
  vendor_ledger: 'Vendor ledger', customer_ledger: 'Customer ledger', bank: 'Bank or cash', unclaimed: 'Un-claimed', skipped: 'Skipped',
}

export const ROW_LABEL: Record<string, string> = {
  opening: 'Opening', load: 'Load', payment: 'Payment', freight_adjustment: 'Freight adjustment', adjustment: 'Adjustment',
  note: 'Note', mixed: 'Load and payment', bank_entry: 'Entry',
}
