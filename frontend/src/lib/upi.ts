import { amountToInput } from './format';

/** NPCI UPI deep link. Opens the payer's UPI app with the amount filled in; SplitKharcha never charges anyone. */
export function upiPayLink(input: { payeeVpa: string; payeeName: string; amountPaise: number; note: string }): string {
  const params = new URLSearchParams({
    pa: input.payeeVpa,
    pn: input.payeeName,
    am: amountToInput(input.amountPaise, 'INR'),
    cu: 'INR',
    tn: input.note.slice(0, 50),
  });
  return `upi://pay?${params.toString()}`;
}
