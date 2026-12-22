import { useId, useState, type SyntheticEvent } from 'react';
import { db } from '../../db/index.ts';
import { updateSelf } from '../../db/bills.ts';
import type { PersonRecord } from '../../db/schema.ts';
import { upiIdProblemMessage, validateUpiId } from '../../upi/vpa.ts';
import { buttonClass } from '../../ui/button.ts';

interface PayerDetailsFormProps {
  self: Pick<PersonRecord, 'name' | 'upiId'>;
  /** Label for the save button, e.g. "Save and show QR codes". */
  submitLabel: string;
  onSaved?: () => void;
}

/** Your name and UPI ID, which every payment request and QR code uses. */
export function PayerDetailsForm({ self, submitLabel, onSaved }: PayerDetailsFormProps) {
  const id = useId();
  const [name, setName] = useState(self.name);
  const [upiId, setUpiId] = useState(self.upiId ?? '');
  const [tried, setTried] = useState(false);
  const [saved, setSaved] = useState(false);

  const check = validateUpiId(upiId);
  const nameMissing = name.trim() === '';
  const upiError = tried && !check.ok ? upiIdProblemMessage(check.reason) : null;

  async function save(event: SyntheticEvent) {
    event.preventDefault();
    setTried(true);
    if (nameMissing || !check.ok) return;
    await updateSelf(db, { name: name.trim().replace(/\s+/g, ' '), upiId: check.value });
    setSaved(true);
    onSaved?.();
  }

  return (
    <form onSubmit={(e) => void save(e)} noValidate>
      <ul className="divide-y divide-separator overflow-hidden rounded-card bg-surface">
        <li className="flex min-h-11 items-center gap-3 px-4">
          <label htmlFor={`${id}-name`} className="w-20 shrink-0 text-body">
            Name
          </label>
          <input
            id={`${id}-name`}
            value={name}
            maxLength={100}
            onChange={(e) => {
              setName(e.target.value);
              setSaved(false);
            }}
            placeholder="Your name"
            autoComplete="name"
            autoCapitalize="words"
            enterKeyHint="next"
            aria-invalid={tried && nameMissing}
            aria-describedby={tried && nameMissing ? `${id}-name-error` : undefined}
            className="min-h-11 min-w-0 flex-1 bg-transparent text-right text-body placeholder:text-label-3 focus-visible:outline-none aria-invalid:text-danger"
          />
        </li>
        <li className="flex min-h-11 items-center gap-3 px-4">
          <label htmlFor={`${id}-upi`} className="w-20 shrink-0 text-body">
            UPI ID
          </label>
          <input
            id={`${id}-upi`}
            value={upiId}
            maxLength={200}
            onChange={(e) => {
              setUpiId(e.target.value);
              setSaved(false);
            }}
            placeholder="name@okicici"
            inputMode="email"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            aria-invalid={upiError !== null}
            aria-describedby={upiError ? `${id}-upi-error` : `${id}-upi-help`}
            className="min-h-11 min-w-0 flex-1 bg-transparent text-right text-body placeholder:text-label-3 focus-visible:outline-none aria-invalid:text-danger"
          />
        </li>
      </ul>
      <div className="px-4 pt-1.5 text-footnote">
        {tried && nameMissing && (
          <p id={`${id}-name-error`} className="text-danger">
            Add your name. Friends see it in their UPI app.
          </p>
        )}
        {upiError ? (
          <p id={`${id}-upi-error`} className="text-danger">
            {upiError}
          </p>
        ) : (
          <p id={`${id}-upi-help`} className="text-label-2">
            Find it in GPay, PhonePe or Paytm under your profile. NoDues never asks for your UPI
            PIN.
          </p>
        )}
      </div>
      <button type="submit" className={buttonClass('primary', 'mt-4 w-full')}>
        {saved ? 'Saved' : submitLabel}
      </button>
    </form>
  );
}
