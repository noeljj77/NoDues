import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { CircleCheck, Copy, ListChecks, MessageCircle, Smartphone } from 'lucide-react';
import { billTitle, type LoadedBill } from '../../db/bills.ts';
import { formatDayMonth } from '../../lib/dates.ts';
import { formatInr } from '../../lib/money.ts';
import { displayName } from '../../lib/names.ts';
import { renderUpiQrSvg } from '../../upi/qr.ts';
import { Avatar } from '../../ui/Avatar.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { Screen } from '../../ui/Screen.tsx';
import { buttonClass } from '../../ui/button.ts';
import { PayerDetailsForm } from '../settings/PayerDetailsForm.tsx';
import { buildPayCards, type PayCard } from './payCards.ts';
import { WithBill } from './useBill.tsx';

export function ResultsScreen() {
  return <WithBill>{(loaded) => <Results loaded={loaded} />}</WithBill>;
}

function Results({ loaded }: { loaded: LoadedBill }) {
  const billId = loaded.bill.id;
  const result = buildPayCards(loaded);
  const title = billTitle(loaded.bill);
  const edit = (
    <Link
      to={`/bills/${billId}/lines`}
      className="flex min-h-11 items-center px-2 text-body text-accent active:opacity-60"
    >
      Edit
    </Link>
  );

  if (!result.ok) {
    const unassigned = result.error.code === 'unassigned_items';
    return (
      <Screen title={title} back={{ to: '/', label: 'Bills' }} action={edit}>
        <EmptyState
          icon={ListChecks}
          title={unassigned ? 'Some items aren’t assigned yet' : 'This bill doesn’t add up yet'}
          actions={
            <Link
              to={`/bills/${billId}/${unassigned ? 'assign' : 'lines'}`}
              className={buttonClass('primary')}
            >
              {unassigned ? 'Assign items' : 'Check the items'}
            </Link>
          }
        >
          {unassigned
            ? 'Give every item to someone, then everyone’s amount appears here.'
            : result.error.message}
        </EmptyState>
      </Screen>
    );
  }

  const { cards, totalPaise, payer, payerUpiId } = result;
  const needsDetails = payerUpiId === null || payer.name.trim() === '';

  return (
    <Screen title={title} back={{ to: '/', label: 'Bills' }} action={edit}>
      <p className="-mt-2 mb-4 flex items-center gap-1.5 text-subhead text-label-2">
        <CircleCheck aria-hidden size={16} className="shrink-0 text-accent" />
        <span>
          {formatDayMonth(new Date(loaded.bill.billedAt))} · Shares add up to{' '}
          <span className="money font-semibold text-label">{formatInr(totalPaise)}</span>
        </span>
      </p>

      {needsDetails && (
        <section aria-labelledby="payer-heading" className="mb-6">
          <h2 id="payer-heading" className="px-4 pb-1 text-title-3 font-semibold">
            Where should friends pay you?
          </h2>
          <p className="px-4 pb-3 text-subhead text-label-2">
            Add your UPI ID once and every card gets a QR code and payment link.
          </p>
          <PayerDetailsForm self={payer} submitLabel="Save and show QR codes" />
        </section>
      )}

      <ul aria-label="What everyone owes" className="flex flex-col gap-4">
        {cards.map((card) => (
          <li key={card.person.id}>
            <PersonCard card={card} payerUpiId={payerUpiId} />
          </li>
        ))}
      </ul>

      <p className="mt-6 px-4 text-footnote text-label-2">
        NoDues never moves money. Friends pay you directly in their own UPI app.
      </p>
    </Screen>
  );
}

function PersonCard({ card, payerUpiId }: { card: PayCard; payerUpiId: string | null }) {
  const { person, split, isPayer, upiUri, shareText } = card;
  const name = displayName(person);
  const headingId = `card-${person.id}`;

  return (
    <article aria-labelledby={headingId} className="rounded-card bg-surface p-4">
      <header className="flex items-center gap-3">
        <Avatar name={person.name || 'You'} index={card.index} isPayer={isPayer} size="lg" />
        <div className="min-w-0 flex-1">
          <h3 id={headingId} className="truncate text-body font-semibold">
            {isPayer ? 'Your share' : name}
          </h3>
          {isPayer && <p className="text-footnote text-label-2">You paid the bill</p>}
        </div>
        <p className="money text-title-1 font-bold">{formatInr(split.totalPaise)}</p>
      </header>

      {(split.items.length > 0 || split.chargesPaise !== 0) && (
        <dl className="mt-3 space-y-1 border-t border-separator pt-3 text-subhead">
          {split.items.map((item) => (
            <div key={item.lineId} className="flex justify-between gap-4">
              <dt className="min-w-0 truncate text-label-2">
                {item.name}
                {item.shares !== item.totalShares && (
                  <span className="money">
                    {' '}
                    ({item.shares}/{item.totalShares})
                  </span>
                )}
              </dt>
              <dd className="money shrink-0">{formatInr(item.paise)}</dd>
            </div>
          ))}
          {split.chargesPaise !== 0 && (
            <div className="flex justify-between gap-4">
              <dt className="text-label-2">
                {split.chargesPaise > 0 ? 'Tax and charges' : 'Discount, after charges'}
              </dt>
              <dd className="money shrink-0">{formatInr(split.chargesPaise)}</dd>
            </div>
          )}
        </dl>
      )}

      {!isPayer && split.totalPaise > 0 && upiUri && shareText && payerUpiId && (
        <PayActions
          uri={upiUri}
          shareText={shareText}
          name={name}
          amount={formatInr(split.totalPaise)}
          payerUpiId={payerUpiId}
        />
      )}
      {!isPayer && split.totalPaise === 0 && (
        <p className="mt-3 text-subhead text-label-2">Nothing to pay.</p>
      )}
    </article>
  );
}

interface PayActionsProps {
  uri: string;
  shareText: string;
  name: string;
  amount: string;
  payerUpiId: string;
}

function PayActions({ uri, shareText, name, amount, payerUpiId }: PayActionsProps) {
  const [copied, setCopied] = useState(false);
  const qr = useMemo(
    () => renderUpiQrSvg(uri, { label: `UPI QR code for ${name} to pay ${amount}` }),
    [uri, name, amount],
  );

  async function copy() {
    try {
      await navigator.clipboard.writeText(`${payerUpiId} ${amount}`);
      setCopied(true);
      window.setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="mt-4">
      <figure className="flex flex-col items-center">
        {/* The SVG is generated by NoDues from the UPI link; nothing user-typed reaches it unescaped. */}
        <div
          className="w-full max-w-60 rounded-xl bg-white p-2 [&>svg]:block [&>svg]:h-auto [&>svg]:w-full"
          dangerouslySetInnerHTML={{ __html: qr }}
        />
        <figcaption className="mt-2 text-footnote text-label-2">
          {name} scans this with any UPI app
        </figcaption>
      </figure>
      <a href={uri} className={buttonClass('primary', 'mt-4 w-full')}>
        <Smartphone aria-hidden size={20} />
        Pay with UPI
      </a>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <a
          href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClass('secondary', 'px-3 whitespace-nowrap')}
        >
          <MessageCircle aria-hidden size={20} />
          WhatsApp
          <span className="sr-only"> message to {name}</span>
        </a>
        <button
          type="button"
          onClick={() => void copy()}
          className={buttonClass('secondary', 'px-3 whitespace-nowrap')}
          aria-live="polite"
        >
          <Copy aria-hidden size={18} />
          {copied ? (
            'Copied'
          ) : (
            <span>
              Copy UPI ID<span className="sr-only"> and amount</span>
            </span>
          )}
        </button>
      </div>
    </div>
  );
}
