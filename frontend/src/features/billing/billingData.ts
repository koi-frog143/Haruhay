import { getWorkspaceSession } from '../../app/workspaceSession'
import { manilaInputDate } from '../../shared/workspaceStore'
import { getResidents } from '../owner/residentsData'
import { paymentDateLabel, paymentMethod } from './paymentApi'

export const money = (amount: number) => new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 2 }).format(amount)
export type LedgerPayment = { id: string; residentId: string; period: string; date: string; method: string; amount: number; reference: string; evidence: string; status: 'Needs review' | 'Approved' | 'Rejected' | 'Reversed'; reviewNote: string; reviewedAt: string }
export function getLedgerPayments(): LedgerPayment[] {
  const workspace = getWorkspaceSession()
  return (workspace?.payments ?? []).map(payment => ({
    id: payment.id, residentId: payment.application_id,
    period: payment.period, date: payment.payment_date, method: paymentMethod[payment.method], amount: payment.amount,
    reference: payment.reference, evidence: payment.has_proof ? 'Private proof attached' : '',
    status: ({ PENDING: 'Needs review', APPROVED: 'Approved', DECLINED: 'Rejected', REVERSED: 'Reversed' } as const)[payment.status],
    reviewNote: payment.decline_reason || payment.reversal_reason || '', reviewedAt: payment.verified_at || '',
  }))
}
export const periodLabel = (period: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', month: 'long', year: 'numeric' }).format(new Date(`${period}-01T00:00:00+08:00`))
export function getBillingSummary(residentId?: string) {
  const session=getWorkspaceSession()
  const owner=session?.account.role==='OWNER'
  const app=session?.applications.find(a=>owner?a.id===residentId:a.tenancy_status==='ACTIVE')
  const terms=app?.tenancy_offer?.terms
  const rent=terms?.applicant_monthly_rent==null?0:Number(terms.applicant_monthly_rent)
  const fixed=(terms?.charges||[]).filter(c=>c.basis==='FIXED_MONTHLY').reduce((sum,c)=>sum+Number(c.amount||0),0)
  const bills=(session?.bills||[]).filter(b=>!owner||b.application_id===app?.id).sort((a,b)=>a.due_date.localeCompare(b.due_date))
  const bill=bills.find(b=>Number(b.balance)>0) ?? bills.at(-1)
  const period=bill?.period||manilaInputDate().slice(0,7)
  const total=bill?Number(owner?bill.application_total:bill.account_total):0
  const paid=bill?Number(owner?bill.application_paid:bill.account_paid):0
  const balance=bill?Number(owner?bill.application_balance:bill.account_balance):0
  const outstanding=bill?Math.max(0,balance-Number(bill.balance)):0
  const due=bill?.due_date||''
  const today=manilaInputDate().slice(0,10)
  const days=bill?Math.round((Date.parse(due+'T00:00:00+08:00')-Date.parse(today+'T00:00:00+08:00'))/86400000):0
  const inGrace = days < 0 && !!bill?.billing_grace_through && bill.billing_grace_through >= today
  const dueState = days < 0 ? (inGrace ? 'grace' : 'overdue') : days === 0 ? 'today' : 'due'
  let timing='Awaiting a posted bill'
  if (bill) {
    if (balance===0) timing='All posted bills paid'
    else if (days===0) timing='Due today'
    else if (days>0) timing=`${days} days remaining`
    else if (inGrace && bill.billing_grace_through) timing=`Grace period through ${paymentDateLabel(bill.billing_grace_through)}`
    else timing=`${-days} days overdue`
  }
  return {period:periodLabel(period),periodKey:period,due,dueLabel:bill?new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Manila',month:'long',day:'numeric'}).format(new Date(due+'T00:00:00+08:00')):'No bill posted',rent:bill?Number(bill.rent):rent,utilities:bill?Number(bill.fixed_charges):fixed,outstanding,total,paid,credit:0,balance,timing,posted:Boolean(bill),agreedMonthly:rent+fixed,hasAgreement:Boolean(terms),variableCharges:(terms?.charges||[]).some(c=>['USAGE_BASED','TO_CONFIRM'].includes(c.basis)),featuredBill:bill,dueState,hasConfirmedRent:terms?.applicant_monthly_rent!=null}
}
export function getResidentPayments() {
  if (getWorkspaceSession()?.account.role !== 'APPLICANT') return []
  return getLedgerPayments().map(payment => ({ id: payment.id, period: periodLabel(payment.period), date: new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(payment.date + 'T00:00:00+08:00')), method: payment.method, amount: money(payment.amount), status: payment.status === 'Approved' ? 'Paid' : payment.status === 'Rejected' ? 'Rejected' : payment.status === 'Reversed' ? 'Reversed' : 'Pending', reviewNote: payment.reviewNote }))
}
export function getPropertyBilling() {
  const collections = getWorkspaceSession()?.collections
  const period = collections?.period ?? manilaInputDate().slice(0,7)
  const ledger = getLedgerPayments()
  const balances = getResidents().filter(resident => resident.status === 'Active' || (getWorkspaceSession()?.bills.some(bill => bill.application_id === resident.id))).map(resident => ({ resident, ...getBillingSummary(resident.id) }))
  const collected = (month: string) => Number(collections?.months[month] ?? 0)
  return {
    period, balances, collected: collected(period), pending: ledger.filter(payment => payment.status === 'Needs review'),
    outstanding: Number(collections?.outstanding ?? 0),
    monthly: Array.from({ length: Number(period.slice(5, 7)) }, (_, index) => {
      const month = `${period.slice(0,4)}-${String(index+1).padStart(2,'0')}`
      return { label: new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'Asia/Manila' }).format(new Date(month + '-01T00:00:00+08:00')), amount: collected(month) }
    }),
  }
}
