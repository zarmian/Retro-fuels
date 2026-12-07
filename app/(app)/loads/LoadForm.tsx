'use client'

import { useForm } from '@/lib/use-form'
import Link from 'next/link'
import { useState } from 'react'
import { formatDate } from '@/lib/dates'
import { compare, computeLoad, formatMoney, formatQty, isNegative, parseDec, toPlain } from '@/lib/money'
import type { Option, PartyOption } from '@/lib/options'
import { saveLoad, type FormState } from './actions'

export type LoadValues = {
  id?: string
  loading_date?: string
  reporting_date?: string | null
  tanker?: string
  product_id?: string
  origin_id?: string
  destination_id?: string
  vendor_id?: string
  loading_qty?: string
  purchase_base?: string
  purchase_adjustments?: string
  customer_id?: string | null
  delivered_qty?: string
  sell_base?: string
  sell_adjustments?: string
  notes?: string | null
}

type Props = {
  values: LoadValues
  options: {
    customers: PartyOption[]; vendors: PartyOption[]; products: Option[]; origins: Option[]; destinations: Option[]
    tankers: string[]; rateGainWarning: string | null
  }
  readOnly: boolean
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function Select({ id, label, items, value, required = true }: { id: string; label: string; items: Option[]; value?: string | null; required?: boolean }) {
  // Switched-off items stay available only when this entry already uses them.
  const shown = items.filter((i) => i.active || i.id === value)
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} name={id} defaultValue={value ?? ''} required={required}>
        <option value="" disabled>Choose</option>
        {shown.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
      </select>
    </div>
  )
}

export function LoadForm({ values, options, readOnly }: Props) {
  const [state, onSubmit, pending] = useForm<FormState>(saveLoad, {})
  const [v, setV] = useState({
    reporting_date: values.reporting_date ?? '',
    vendor_id: values.vendor_id ?? '',
    loading_qty: values.loading_qty ?? '',
    purchase_base: values.purchase_base ?? '',
    purchase_adjustments: values.purchase_adjustments ?? '',
    customer_id: values.customer_id ?? '',
    delivered_qty: values.delivered_qty ?? '',
    sell_base: values.sell_base ?? '',
    sell_adjustments: values.sell_adjustments ?? '',
  })
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value })

  const sold = v.customer_id !== ''
  const f = computeLoad({
    loadingQty: v.loading_qty, purchaseBase: v.purchase_base, purchaseAdjustments: v.purchase_adjustments,
    deliveredQty: sold ? v.delivered_qty : '', sellBase: sold ? v.sell_base : '', sellAdjustments: v.sell_adjustments,
  })
  const customer = options.customers.find((c) => c.id === v.customer_id)
  const dueDate = sold && v.reporting_date && customer?.customerDays != null ? addDays(v.reporting_date, customer.customerDays) : null
  const warning = options.rateGainWarning ? parseDec(options.rateGainWarning) : null
  const loss = f.perLitre && isNegative(f.perLitre)
  const high = f.perLitre && warning && compare(f.perLitre, warning) > 0
  const show = (d: ReturnType<typeof parseDec>, fmt = formatMoney) => (d ? fmt(toPlain(d)) : '—')

  const vendorItems = options.vendors.map((p) => ({ id: p.id, name: p.name, active: p.active }))
  const customerItems = options.customers.filter((p) => p.active || p.id === values.customer_id)

  return (
    <form onSubmit={onSubmit} className="split">
      <div className="split-main">
        {state.error ? <div role="alert" className="message message-error">{state.error}</div> : null}
        {values.id ? <input type="hidden" name="id" value={values.id} /> : null}
        <fieldset className="fieldset" disabled={readOnly}>
          <legend>Trip</legend>
          <div className="form-row">
            <div className="field">
              <label htmlFor="loading_date">Loading date</label>
              <input id="loading_date" name="loading_date" type="date" required defaultValue={values.loading_date ?? ''} />
            </div>
            <div className="field">
              <label htmlFor="reporting_date">Reporting date</label>
              <input id="reporting_date" name="reporting_date" type="date" value={v.reporting_date} onChange={set('reporting_date')} />
            </div>
            <div className="field">
              <label htmlFor="tanker">Tanker no.</label>
              <input id="tanker" name="tanker" list="tanker-list" required autoComplete="off" defaultValue={values.tanker ?? ''} className="mono" />
              <datalist id="tanker-list">{options.tankers.map((t) => <option key={t} value={t} />)}</datalist>
            </div>
          </div>
          <div className="form-row" style={{ marginTop: 16 }}>
            <Select id="product_id" label="Product" items={options.products} value={values.product_id} />
            <Select id="origin_id" label="Origin" items={options.origins} value={values.origin_id} />
            <Select id="destination_id" label="Destination" items={options.destinations} value={values.destination_id} />
          </div>
        </fieldset>

        <div className="split" style={{ gap: 16 }}>
          <fieldset className="fieldset" style={{ flex: '1 1 300px' }} disabled={readOnly}>
            <legend>Bought from <span className="muted" style={{ fontFamily: 'var(--sans)', fontWeight: 400 }}>(payable)</span></legend>
            <div className="form" style={{ gap: 12 }}>
              <div className="field">
                <label htmlFor="vendor_id">Vendor</label>
                <select id="vendor_id" name="vendor_id" required value={v.vendor_id} onChange={set('vendor_id')}>
                  <option value="" disabled>Choose</option>
                  {vendorItems.filter((p) => p.active || p.id === values.vendor_id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="loading_qty">Loading qty (litres)</label>
                <input id="loading_qty" name="loading_qty" inputMode="decimal" required value={v.loading_qty} onChange={set('loading_qty')} />
              </div>
              <div className="form-row" style={{ gap: 12 }}>
                <div className="field" style={{ flexBasis: 120 }}>
                  <label htmlFor="purchase_base">Base price</label>
                  <input id="purchase_base" name="purchase_base" inputMode="decimal" required value={v.purchase_base} onChange={set('purchase_base')} />
                </div>
                <div className="field" style={{ flexBasis: 120 }}>
                  <label htmlFor="purchase_adjustments">Adjustments</label>
                  <input id="purchase_adjustments" name="purchase_adjustments" placeholder="-3 -10.2" value={v.purchase_adjustments} onChange={set('purchase_adjustments')} />
                </div>
              </div>
              <div className="computed">
                <span className="muted" style={{ fontSize: 13, marginBottom: 4 }}>Purchasing rate</span>
                <span className="computed-value">{f.purchasingRate ? toPlain(f.purchasingRate) : '—'}</span>
              </div>
            </div>
          </fieldset>

          <fieldset className="fieldset" style={{ flex: '1 1 300px' }} disabled={readOnly}>
            <legend>Sold to <span className="muted" style={{ fontFamily: 'var(--sans)', fontWeight: 400 }}>(receivable)</span></legend>
            <div className="form" style={{ gap: 12 }}>
              <div className="field">
                <label htmlFor="customer_id">Customer</label>
                <select id="customer_id" name="customer_id" value={v.customer_id} onChange={set('customer_id')}>
                  <option value="">Not sold yet (unsold)</option>
                  {customerItems.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <fieldset disabled={!sold} className="form" style={{ gap: 12 }}>
                <div className="field">
                  <label htmlFor="delivered_qty">Delivered qty (litres)</label>
                  <input id="delivered_qty" name="delivered_qty" inputMode="decimal" required={sold} value={v.delivered_qty} onChange={set('delivered_qty')} />
                </div>
                <div className="form-row" style={{ gap: 12 }}>
                  <div className="field" style={{ flexBasis: 120 }}>
                    <label htmlFor="sell_base">Base price</label>
                    <input id="sell_base" name="sell_base" inputMode="decimal" required={sold} value={v.sell_base} onChange={set('sell_base')} />
                  </div>
                  <div className="field" style={{ flexBasis: 120 }}>
                    <label htmlFor="sell_adjustments">Adjustments</label>
                    <input id="sell_adjustments" name="sell_adjustments" placeholder="-1 +7.45" value={v.sell_adjustments} onChange={set('sell_adjustments')} />
                  </div>
                </div>
                <div className="computed">
                  <span className="muted" style={{ fontSize: 13, marginBottom: 4 }}>Selling rate</span>
                  <span className="computed-value">{f.sellingRate ? toPlain(f.sellingRate) : '—'}</span>
                </div>
              </fieldset>
            </div>
          </fieldset>
        </div>

        {loss ? <div role="status" className="message message-warning">Rate gain is {toPlain(f.perLitre!)} per litre, a loss. Check both rates before saving.</div> : null}
        {high ? <div role="status" className="message message-warning">Rate gain is {toPlain(f.perLitre!)} per litre, above the warning level of {options.rateGainWarning}. Check both rates before saving.</div> : null}

        <fieldset className="fieldset" disabled={readOnly}>
          <legend>Notes</legend>
          <textarea id="notes" name="notes" aria-label="Notes" defaultValue={values.notes ?? ''} />
        </fieldset>

        {readOnly ? null : (
          <div className="actions">
            <button type="submit" name="next" value="view" className="btn-main" disabled={pending}>{pending ? 'Saving' : 'Save load'}</button>
            {values.id ? null : <button type="submit" name="next" value="another" className="btn" disabled={pending}>Save and add another</button>}
            <Link href={values.id ? `/loads/${values.id}` : '/loads'} className="btn">Cancel</Link>
          </div>
        )}
      </div>

      <aside aria-label="Calculated totals" className="split-aside panel panel-pad">
        <h2 style={{ fontSize: 15, marginBottom: 8 }}>This load</h2>
        <div className="sums">
          <div><span>Total payable</span><span className="figure">{show(f.totalPayable)}</span></div>
          <div><span>Total receivable</span><span className="figure">{sold ? show(f.totalReceivable) : 'Unsold'}</span></div>
          <div>
            <span>Shortage</span>
            <span className="figure">{f.shortageQty ? `${formatQty(toPlain(f.shortageQty))} L · ${show(f.shortageAmount)}` : '—'}</span>
          </div>
          <div>
            <span>Rate gain</span>
            <span className={`figure ${f.rateGain && !isNegative(f.rateGain) ? 'positive' : f.rateGain ? 'negative' : ''}`}>{show(f.rateGain)}</span>
          </div>
          <div><span>Per litre</span><span className="figure">{f.perLitre ? toPlain(f.perLitre) : '—'}</span></div>
          <div><span>Customer due date</span><span className="figure">{dueDate ? formatDate(dueDate) : sold && !v.reporting_date ? 'Not reported' : '—'}</span></div>
        </div>
        <p className="muted" style={{ margin: '10px 0 0', fontSize: 13 }}>
          {sold ? 'Saving posts this load to both ledgers.' : 'An unsold load is saved but not posted. It posts when a customer is added.'}
        </p>
      </aside>
    </form>
  )
}
