import { readWorkspaceValue, saveWorkspaceValue } from '../../shared/workspaceStore'

export { money, getBillingSummary, getResidentPayments } from '../billing/billingData'
export { getVisitorEntries, getVisitorRequests } from '../visitors/visitorData'

export const paymentChannels = ['GCash', 'Bank transfer', 'Front desk'] as const
export type PaymentChannel = typeof paymentChannels[number]
export function getPaymentChannel() { return readWorkspaceValue<PaymentChannel>('haruhay-payment-channel', 'GCash', (value): value is PaymentChannel => paymentChannels.includes(value as PaymentChannel)) }
export function savePaymentChannel(value: PaymentChannel) { saveWorkspaceValue('haruhay-payment-channel', value) }
