'use client'

import { useForm } from '@/lib/use-form'
import Link from 'next/link'
import { useState } from 'react'
import { formatDate } from '@/lib/dates'
import { add, formatMoney, parseDec, sub, toPlain } from '@/lib/money'
import type { Option, PartyOption } from '@/lib/options'
import { savePayment, type FormState } from './actions'

export type PaymentValues = {
  id?: string; kind?: string; payment_date?: string; customer_id?: string | null; vendor_id?: string | null
  bank_account_id?: string | null; counter_bank?: string | null; mode?: string | null; reference?: string | null
  amount?: string; description?: string | null
}
export type Recent = { payer: string; date: string; to: string; bank: string; mode: string; reference: string; amount: string }
type Props = {
  values: PaymentValues
  options: { customers: PartyOption[]; vendors: PartyOption[]; banks: (Option & { kind: string; bank: string | null })[] }
  balances: { receivable: Record<string, string>; payable: Record<string, string>; bank: Record<string, string> }
  counterBanks: string[]
  recent: Recent[]
  readOnly: boolean
  showBankBalance?: boolean
}

const MODES = ['ONLINE', 'IBFT', 'RTGS', 'CHEQUE', 'CASH']

function initialPayer(v: PaymentValues) {
  return v.kind === 'retro_to_vendor' ? 'retro' : v.kind === 'unclaimed' ? 'unclaimed' : v.customer_id ? `c:${v.customer_id}` : ''
}
function initialPayee(v: PaymentValues) {
  if ((v.kind === 'customer_to_retro' || v.kind === 'unclaimed') && v.bank_account_id) return `b:${v.bank_account_id}`
  return v.vendor_id ? `v:${v.vendor_id}` : ''
}

export function PaymentForm({ values, options, balances, counterBanks, recent, readOnly, showBankBalance = true }: Props) {
  const [state, onSubmit, pending] = useForm<FormState>(savePayment, {})
  const [payer, setPayer] = useState(initialPayer(values))
  const [payee, setPayee] = useState(initialPayee(values))
  const [fromBank, setFromBank] = useState(values.kind === 'retro_to_vendor' ? values.bank_account_id ?? '' : '')
  const [amount, setAmount] = useState(values.amount ?? '')

  const customerId = payer.startsWith('c:') ? payer.slice(2) : ''
  const vendorId = payee.startsWith('v:') ? payee.slice(2) : ''
  const kind = payer === 'retro' ? (vendorId ? 'retro_to_vendor' : '')
    : payer === 'unclaimed' ? (payee.startsWith('b:') ? 'unclaimed' : '')
    : customerId ? (vendorId ? 'customer_to_vendor' : payee.startsWith('b:') ? 'customer_to_retro' : '') : ''
  const bankId = kind === 'customer_to_retro' || kind === 'unclaimed' ? payee.slice(2) : kind === 'retro_to_vendor' ? fromBank : ''

  // Before and after, taking out this payment's own effect when it is being changed.
  const amt = parseDec(amount) ?? { v: BigInt(0), s: 0 }
  const orig = parseDec(values.amount ?? '0') ?? { v: BigInt(0), s: 0 }
  const was = (cond: boolean) => (values.id && cond ? orig : { v: BigInt(0), s: 0 })
  const custBefore = customerId ? add(parseDec(balances.receivable[customerId] ?? '0')!, was(values.customer_id === customerId)) : null
  const vendBefore = vendorId ? add(parseDec(balances.payable[vendorId] ?? '0')!, was(values.vendor_id === vendorId)) : null
  const origBankEffect = values.kind === 'customer_to_retro' || values.kind === 'unclaimed' ? orig : { v: -orig.v, s: orig.s }
  const bankBefore = bankId ? sub(parseDec(balances.bank[bankId] ?? '0')!, values.id && values.bank_account_id === bankId ? origBankEffect : { v: BigInt(0), s: 0 }) : null
  const bankAfter = bankBefore ? (kind === 'customer_to_retro' || kind === 'unclaimed' ? add(bankBefore, amt) : sub(bankBefore, amt)) : null
  const m = (d: ReturnType<typeof parseDec>) => (d ? formatMoney(toPlain(d)) : '—')

  const customer = options.customers.find((c) => c.id === customerId)
  const vendor = options.vendors.find((c) => c.id === vendorId)
  const bank = options.banks.find((b) => b.id === bankId)
  const payerName = payer === 'retro' ? 'Retro' : payer === 'unclaimed' ? 'Not known yet (un-claimed)' : customer?.name ?? ''
  const lastFive = recent.filter((r) => r.payer === payerName).slice(0, 5)
  const active = <T extends Option>(xs: T[], keep: (string | null | undefined)[]) => xs.filter((x) => x.active || keep.includes(x.id))

  return (
    <div className="split">
      <div className="split-main">
        <form onSubmit={onSubmit} className="form" style={{ gap: 16 }}>
          {state.error ? <div role="alert" className="message message-error">{state.error}</div> : null}
          {state.duplicates ? (
            <div role="alert" className="message message-warning">
              This reference is already entered: {state.duplicates.join('; ')}. Change the reference, or save anyway if this is a different payment.
            </div>
          ) : null}
          {values.id ? <input type="hidden" name="id" value={values.id} /> : null}
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="customer_id" value={customerId} />
          <input type="hidden" name="vendor_id" value={vendorId} />
          <input type="hidden" name="bank_account_id" value={bankId} />
          <fieldset className="fieldset" disabled={readOnly}>
            <legend>Payment</legend>
            <div className="form-row">
              <div className="field">
                <label htmlFor="payer">Paid by</label>
                <select id="payer" value={payer} onChange={(e) => {
                  const next = e.target.value
                  setPayer(next)
                  if (next === 'retro' && payee.startsWith('b:')) setPayee('')
                  if (next === 'unclaimed' && payee.startsWith('v:')) setPayee('')
                }} required>
                  <option value="" disabled>Choose</option>
                  <option value="retro">Retro Fuels, from its own account</option>
                  <option value="unclaimed">Not known yet (un-claimed)</option>
                  {active(options.customers, [values.customer_id]).map((c) => <option key={c.id} value={`c:${c.id}`}>{c.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="payee">Paid to</label>
                <select id="payee" value={payee} onChange={(e) => setPayee(e.target.value)} required>
                  <option value="" disabled>Choose</option>
                  {payer !== 'unclaimed' ? active(options.vendors, [values.vendor_id]).map((v) => <option key={v.id} value={`v:${v.id}`}>{v.name} (vendor)</option>) : null}
                  {payer !== 'retro' ? active(options.banks, [values.bank_account_id]).map((b) => <option key={b.id} value={`b:${b.id}`}>Retro Fuels account {b.name}</option>) : null}
                </select>
              </div>
            </div>
            <div className="form-row" style={{ marginTop: 16 }}>
              <div className="field">
                <label htmlFor="payment_date">Date</label>
                <input id="payment_date" name="payment_date" type="date" required defaultValue={values.payment_date ?? ''} />
              </div>
              {payer === 'retro' ? (
                <div className="field">
                  <label htmlFor="from_bank">From Retro account</label>
                  <select id="from_bank" value={fromBank} onChange={(e) => setFromBank(e.target.value)} required>
                    <option value="" disabled>Choose</option>
                    {active(options.banks, [values.bank_account_id]).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </div>
              ) : kind === 'customer_to_vendor' || !payee.startsWith('b:') ? (
                <div className="field">
                  <label htmlFor="counter_bank">Bank</label>
                  <input id="counter_bank" name="counter_bank" list="bank-list" autoComplete="off" defaultValue={values.counter_bank ?? ''} placeholder="HBL, MCB, MBL" />
                  <datalist id="bank-list">{counterBanks.map((b) => <option key={b} value={b} />)}</datalist>
                </div>
              ) : null}
              <div className="field">
                <label htmlFor="mode">Mode</label>
                <select id="mode" name="mode" defaultValue={values.mode ?? ''}>
                  <option value="">Not given</option>
                  {MODES.map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              </div>
            </div>
            <div className="form-row" style={{ marginTop: 16 }}>
              <div className="field">
                <label htmlFor="reference">Reference or cheque no.</label>
                <input id="reference" name="reference" className="mono" defaultValue={values.reference ?? ''} />
                <div className="hint">Checked against earlier payments when you save.</div>
              </div>
              <div className="field">
                <label htmlFor="amount">Amount</label>
                <input id="amount" name="amount" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} />
              </div>
            </div>
            <div style={{ marginTop: 16 }}>
              <label htmlFor="description">Notes</label>
              <input id="description" name="description" defaultValue={values.description ?? ''} />
            </div>
          </fieldset>
          {readOnly ? null : (
            <div className="actions">
              {state.duplicates ? (
                <button type="submit" name="confirm" value="1" className="btn-main" disabled={pending}>Save anyway</button>
              ) : (
                <button type="submit" name="next" value="view" className="btn-main" disabled={pending}>{pending ? 'Saving' : 'Save payment'}</button>
              )}
              {values.id || state.duplicates ? null : <button type="submit" name="next" value="another" className="btn" disabled={pending}>Save and add another</button>}
              <Link href={values.id ? `/payments/${values.id}` : '/payments'} className="btn">Cancel</Link>
            </div>
          )}
        </form>

        {payerName ? (
          <section className="panel table-wrap">
            <div className="panel-head"><h2>Last payments by {payerName}</h2></div>
            <table>
              <thead><tr><th>Date</th><th>Paid to</th><th className="hide-phone">Bank</th><th className="hide-phone">Mode</th><th>Reference</th><th className="num">Amount</th></tr></thead>
              <tbody>
                {lastFive.map((r, i) => (
                  <tr key={i}>
                    <td>{formatDate(r.date)}</td><td>{r.to}</td><td className="hide-phone">{r.bank}</td><td className="hide-phone">{r.mode}</td>
                    <td className="mono muted">{r.reference}</td><td className="num">{formatMoney(r.amount)}</td>
                  </tr>
                ))}
                {lastFive.length === 0 ? <tr><td colSpan={6} className="muted">None yet.</td></tr> : null}
              </tbody>
            </table>
          </section>
        ) : null}
      </div>

      <aside aria-label="Effect of this payment" className="split-aside panel panel-pad">
        <h2 style={{ fontSize: 15, marginBottom: 8 }}>One entry updates</h2>
        <div className="sums">
          <div style={{ flexDirection: 'column', gap: 2 }}>
            <span className="muted" style={{ fontSize: 13 }}>Customer ledger</span>
            {customer ? (
              <><span>{customer.name} · net receivable</span><span className="figure">{m(custBefore)} to {m(custBefore ? sub(custBefore, amt) : null)}</span></>
            ) : <span>{payer === 'retro' ? 'No customer. Retro is paying.' : payer === 'unclaimed' ? 'No customer yet. Held as un-claimed until the payer is known.' : 'Choose who paid.'}</span>}
          </div>
          <div style={{ flexDirection: 'column', gap: 2 }}>
            <span className="muted" style={{ fontSize: 13 }}>Vendor ledger</span>
            {vendor ? (
              <><span>{vendor.name} · net payable</span><span className="figure">{m(vendBefore)} to {m(vendBefore ? sub(vendBefore, amt) : null)}</span></>
            ) : <span>No change.</span>}
          </div>
          <div style={{ flexDirection: 'column', gap: 2 }}>
            <span className="muted" style={{ fontSize: 13 }}>Bank and cash</span>
            {bank ? (
              <><span>{bank.name}</span><span className="figure">{showBankBalance ? `${m(bankBefore)} to ${m(bankAfter)}` : `${kind === 'retro_to_vendor' ? 'Down' : 'Up'} by ${m(amt)}`}</span></>
            ) : <span>{kind === 'customer_to_vendor' ? 'No bank entry. Paid directly to the vendor.' : 'No change.'}</span>}
          </div>
        </div>
        <p className="muted" style={{ margin: '10px 0 0', fontSize: 13 }}>Balances are from the entries in this system.</p>
      </aside>
    </div>
  )
}
