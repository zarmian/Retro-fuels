'use client'

import Link from 'next/link'
import { useState } from 'react'
import { add, formatMoney, parseDec, sub, toPlain, type Dec } from '@/lib/money'
import type { Option } from '@/lib/options'
import { useForm } from '@/lib/use-form'
import { saveBankEntry, type FormState } from './actions'

export type BankEntryValues = {
  id?: string; kind?: string; entry_date?: string; bank_account_id?: string | null; to_bank_account_id?: string | null
  account_id?: string | null; amount?: string; particulars?: string | null; instrument?: string | null
}
type Props = {
  values: BankEntryValues
  banks: Option[]
  categories: (Option & { section: string })[]
  balances: Record<string, string>
  showBalances: boolean
  readOnly: boolean
}

const ZERO: Dec = { v: BigInt(0), s: 0 }

export function BankEntryForm({ values, banks, categories, balances, showBalances, readOnly }: Props) {
  const [state, onSubmit, pending] = useForm<FormState>(saveBankEntry, {})
  const [kind, setKind] = useState(values.kind ?? 'out')
  const [from, setFrom] = useState(values.bank_account_id ?? '')
  const [to, setTo] = useState(values.to_bank_account_id ?? '')
  const [amount, setAmount] = useState(values.amount ?? '')
  const amt = parseDec(amount) ?? ZERO
  const orig = parseDec(values.amount ?? '0') ?? ZERO

  // This entry's own earlier effect on an account, taken out when it is being changed.
  const earlier = (acct: string): Dec => {
    if (!values.id) return ZERO
    if (values.kind === 'in' && values.bank_account_id === acct) return orig
    if (values.kind === 'out' && values.bank_account_id === acct) return { v: -orig.v, s: orig.s }
    if (values.kind === 'transfer' && values.bank_account_id === acct) return { v: -orig.v, s: orig.s }
    if (values.kind === 'transfer' && values.to_bank_account_id === acct) return orig
    return ZERO
  }
  const before = (acct: string) => sub(parseDec(balances[acct] ?? '0') ?? ZERO, earlier(acct))
  const m = (d: Dec) => formatMoney(toPlain(d))
  const fromBefore = from ? before(from) : null
  const fromAfter = fromBefore ? (kind === 'in' ? add(fromBefore, amt) : sub(fromBefore, amt)) : null
  const toBefore = kind === 'transfer' && to ? before(to) : null
  const name = (id: string) => banks.find((b) => b.id === id)?.name ?? ''
  const shown = <T extends Option>(xs: T[], keep: (string | null | undefined)[]) => xs.filter((x) => x.active || keep.includes(x.id))
  const sections = [...new Set(shown(categories, [values.account_id]).map((c) => c.section))]

  return (
    <form onSubmit={onSubmit} className="split">
      <div className="split-main">
        {state.error ? <div role="alert" className="message message-error">{state.error}</div> : null}
        {values.id ? <input type="hidden" name="id" value={values.id} /> : null}
        <fieldset className="fieldset" disabled={readOnly}>
          <legend>Entry</legend>
          <div className="form-row">
            <div className="field">
              <label htmlFor="kind">Type</label>
              <select id="kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="in">Money in</option>
                <option value="out">Money out</option>
                <option value="transfer">Transfer between Retro accounts</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="entry_date">Date</label>
              <input id="entry_date" name="entry_date" type="date" required defaultValue={values.entry_date ?? ''} />
            </div>
          </div>
          <div className="form-row" style={{ marginTop: 16 }}>
            <div className="field">
              <label htmlFor="bank_account_id">{kind === 'transfer' ? 'From account' : 'Retro account'}</label>
              <select id="bank_account_id" name="bank_account_id" required value={from} onChange={(e) => setFrom(e.target.value)}>
                <option value="" disabled>Choose</option>
                {shown(banks, [values.bank_account_id]).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
            {kind === 'transfer' ? (
              <div className="field">
                <label htmlFor="to_bank_account_id">To account</label>
                <select id="to_bank_account_id" name="to_bank_account_id" required value={to} onChange={(e) => setTo(e.target.value)}>
                  <option value="" disabled>Choose</option>
                  {shown(banks, [values.to_bank_account_id]).filter((b) => b.id !== from).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
            ) : (
              <div className="field">
                <label htmlFor="account_id">For</label>
                <select id="account_id" name="account_id" required defaultValue={values.account_id ?? ''}>
                  <option value="" disabled>Choose</option>
                  {sections.map((sec) => (
                    <optgroup key={sec} label={sec}>
                      {shown(categories, [values.account_id]).filter((c) => c.section === sec).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </optgroup>
                  ))}
                </select>
                <div className="hint">Customer and vendor money goes through New payment.</div>
              </div>
            )}
          </div>
          <div className="form-row" style={{ marginTop: 16 }}>
            <div className="field">
              <label htmlFor="amount">Amount</label>
              <input id="amount" name="amount" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="instrument">Instrument no.</label>
              <input id="instrument" name="instrument" className="mono" defaultValue={values.instrument ?? ''} placeholder="Cheque or reference" />
            </div>
          </div>
          <div style={{ marginTop: 16 }}>
            <label htmlFor="particulars">Particulars</label>
            <input id="particulars" name="particulars" defaultValue={values.particulars ?? ''} placeholder="For example: salary for June, Farid Sb" />
          </div>
        </fieldset>
        {readOnly ? null : (
          <div className="actions">
            <button type="submit" name="next" value="view" className="btn-main" disabled={pending}>{pending ? 'Saving' : 'Save entry'}</button>
            {values.id ? null : <button type="submit" name="next" value="another" className="btn" disabled={pending}>Save and add another</button>}
            <Link href={values.id ? `/bank/entries/${values.id}` : '/bank'} className="btn">Cancel</Link>
          </div>
        )}
      </div>
      <aside aria-label="Effect of this entry" className="split-aside panel panel-pad">
        <h2 style={{ fontSize: 15, marginBottom: 8 }}>Balances</h2>
        <div className="sums">
          {from ? (
            <div style={{ flexDirection: 'column', gap: 2 }}>
              <span>{name(from)}</span>
              <span className="figure">{showBalances && fromBefore && fromAfter ? `${m(fromBefore)} to ${m(fromAfter)}` : kind === 'in' ? `Up by ${m(amt)}` : `Down by ${m(amt)}`}</span>
            </div>
          ) : <div><span className="muted">Choose the account.</span></div>}
          {kind === 'transfer' && to ? (
            <div style={{ flexDirection: 'column', gap: 2 }}>
              <span>{name(to)}</span>
              <span className="figure">{showBalances && toBefore ? `${m(toBefore)} to ${m(add(toBefore, amt))}` : `Up by ${m(amt)}`}</span>
            </div>
          ) : null}
        </div>
        <p className="muted" style={{ margin: '10px 0 0', fontSize: 13 }}>Balances are from the entries in this system.</p>
      </aside>
    </form>
  )
}
