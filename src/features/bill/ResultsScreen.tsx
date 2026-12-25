import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  Check,
  CircleCheck,
  Copy,
  ListChecks,
  MessageCircle,
  QrCode,
  Smartphone,
} from 'lucide-react';
import { db } from '../../db/index.ts';
import { billTitle, setPersonPaid, type LoadedBill } from '../../db/bills.ts';
import { formatDayMonth } from '../../lib/dates.ts';
import { formatInr } from '../../lib/money.ts';
import { displayName } from '../../lib/names.ts';
import { renderUpiQrSvg } from '../../upi/qr.ts';
import { Avatar } from '../../ui/Avatar.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { Screen } from '../../ui/Screen.tsx';
import { buttonClass } from '../../ui/button.ts';
import { PayerDetailsForm } from '../settings/PayerDetailsForm.tsx';
import { CurrencyNotice } from './CurrencyNotice.tsx';
import { DeleteBillButton } from './DeleteBillButton.tsx';
import { buildPayCards, type PayCard } from './payCards.ts';
import { canShareImages, qrImage } from './qrImage.ts';
import { WithBill } from './useBill.tsx';

/** Whether this person has something to pay the payer. */
const owesMoney = (card: PayCard) => !card.isPayer && card.split.totalPaise > 0;

export function ResultsScreen() {
  return <WithBill>{(loaded) => <Results loaded={loaded} />}</WithBill>;
}

function Results({ loaded }: { loaded: LoadedBill }) {
  const billId = loaded.bill.id;
  const result = buildPayCards(loaded);
  const title = billTitle(loaded.bill);
  const settled = loaded.bill.status === 'settled';
  const back = settled ? { to: '/history', label: 'History' } : { to: '/', label: 'Bills' };

  const deleteButton = <DeleteBillButton billId={billId} backTo={back.to} />;
  const edit = (
    <Link
      to={`/bills/${billId}/lines`}
      className="flex min-h-11 items-center px-2 text-body text-accent active:opacity-60"
    >
      Edit
    </Link>
  );

  if (!result.ok && result.unfinished) {
    return (
      <Screen title={title} back={back} action={edit}>
        <EmptyState
          icon={ListChecks}
          title="This bill has a line to finish"
          actions={
            <Link to={`/bills/${billId}/lines`} className={buttonClass('primary')}>
              Check the items
            </Link>
          }
        >
          A name or price is missing or can’t be read. Fix it, then everyone’s amount appears here.
        </EmptyState>
        {deleteButton}
      </Screen>
    );
  }
  if (!result.ok) {
    const unassigned = result.error.code === 'unassigned_items';
    return (
      <Screen title={title} back={back} action={edit}>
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
        {deleteButton}
      </Screen>
    );
  }

  const { cards, totalPaise, payer, payerUpiId } = result;
  const needsDetails = payerUpiId === null || payer.name.trim() === '';
  // Everyone with something to pay; the bill settles once they all have.
  const owing = cards.filter(owesMoney);
  const paidCount = owing.filter((c) => c.duePaise === 0).length;

  return (
    <Screen title={title} back={back} action={edit}>
      <p className="-mt-2 mb-4 flex items-center gap-1.5 text-subhead text-label-2">
        <CircleCheck aria-hidden size={16} className="shrink-0 text-accent" />
        <span>
          {formatDayMonth(new Date(loaded.bill.billedAt))} · Shares add up to{' '}
          <span className="money font-semibold text-label">{formatInr(totalPaise)}</span>
        </span>
      </p>

      <CurrencyNotice photoId={loaded.bill.photoId} />

      {(owing.length > 0 || settled) && (
        <p
          role="status"
          className={`mb-4 rounded-card px-4 py-3 text-subhead ${
            settled ? 'bg-accent-tint text-label' : 'bg-surface text-label-2'
          }`}
        >
          {settled ? (
            <>
              <span className="font-semibold">
                {owing.length > 0 ? 'Everyone has paid you back.' : 'Nobody owes you anything.'}
              </span>{' '}
              This bill is in History.
            </>
          ) : (
            <>
              <span className="money font-semibold text-label">
                {paidCount} of {owing.length}
              </span>{' '}
              paid you back. Tick each friend off as their payment comes in.
            </>
          )}
        </p>
      )}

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
            <PersonCard
              card={card}
              payerUpiId={payerUpiId}
              payerName={payer.name}
              onPaid={(paid) => void setPersonPaid(db, billId, card.person.id, paid)}
            />
          </li>
        ))}
      </ul>

      <p className="mt-6 px-4 text-footnote text-label-2">
        NoDues never moves money. Friends pay you directly in their own UPI app.
      </p>
      {deleteButton}
    </Screen>
  );
}

interface PersonCardProps {
  card: PayCard;
  payerUpiId: string | null;
  payerName: string;
  onPaid: (paid: boolean) => void;
}

function PersonCard({ card, payerUpiId, payerName, onPaid }: PersonCardProps) {
  const { person, split, isPayer, duePaise, upiUri, shareText } = card;
  const name = displayName(person);
  const headingId = `card-${person.id}`;
  const owes = owesMoney(card);
  const paid = owes && duePaise === 0;
  // The bill changed after they paid, so what they paid isn't their share any more.
  const paidPaise = person.paidAt === null ? null : (person.paidPaise ?? null);
  const changed = !isPayer && paidPaise !== null && paidPaise !== split.totalPaise;

  return (
    <article aria-labelledby={headingId} className="rounded-card bg-surface p-4">
      <header className="flex items-center gap-3">
        <Avatar name={person.name || 'You'} index={card.index} isPayer={isPayer} size="lg" />
        <div className="min-w-0 flex-1">
          <h3 id={headingId} className="truncate text-body font-semibold">
            {isPayer ? 'Your share' : name}
          </h3>
          {isPayer && <p className="text-footnote text-label-2">You paid the bill</p>}
          {paid && person.paidAt && (
            <p className="flex items-center gap-1 text-footnote font-medium text-accent">
              <CircleCheck aria-hidden size={14} />
              Paid {formatDayMonth(new Date(person.paidAt))}
            </p>
          )}
        </div>
        <p className="money text-title-1 font-bold">{formatInr(split.totalPaise)}</p>
      </header>

      {changed && (
        <p className="mt-3 text-subhead text-label-2">
          Paid <span className="money">{formatInr(paidPaise)}</span> before the bill changed.{' '}
          <span className="font-semibold text-label">
            <span className="money">{formatInr(Math.abs(split.totalPaise - paidPaise))}</span>{' '}
            {duePaise > 0 ? 'left to pay.' : 'more than their share.'}
          </span>
        </p>
      )}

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

      {owes && !paid && upiUri && shareText && payerUpiId && (
        <PayActions
          uri={upiUri}
          shareText={shareText}
          name={name}
          amount={formatInr(duePaise)}
          payerUpiId={payerUpiId}
          payerName={payerName}
        />
      )}
      {!isPayer && split.totalPaise === 0 && !changed && (
        <p className="mt-3 text-subhead text-label-2">Nothing to pay.</p>
      )}
      {owes && !paid && (
        <button
          type="button"
          onClick={() => {
            onPaid(true);
          }}
          aria-label={`Mark ${name} as paid`}
          className={buttonClass('secondary', 'mt-2 w-full')}
        >
          <Check aria-hidden size={20} />
          Mark as paid
        </button>
      )}
      {(paid || changed) && (
        <button
          type="button"
          onClick={() => {
            onPaid(false);
          }}
          aria-label={`Mark ${name} as not paid`}
          className="mt-2 -mb-2 flex min-h-11 items-center text-subhead text-accent active:opacity-60"
        >
          Mark as not paid
        </button>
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
  payerName: string;
}

function PayActions({ uri, shareText, name, amount, payerUpiId, payerName }: PayActionsProps) {
  const [copied, setCopied] = useState(false);
  const [shareFailed, setShareFailed] = useState(false);
  const [canShare] = useState(canShareImages);
  const qr = useMemo(
    () => renderUpiQrSvg(uri, { label: `UPI QR code for ${name} to pay ${amount}` }),
    [uri, name, amount],
  );

  async function shareQr() {
    setShareFailed(false);
    try {
      const image = await qrImage(uri, `Pay ${amount} to ${payerName}`, payerUpiId);
      await navigator.share({ files: [image], text: shareText });
    } catch (error) {
      // Closing the share sheet isn't a failure.
      if (!(error instanceof DOMException && error.name === 'AbortError')) setShareFailed(true);
    }
  }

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
      {canShare && (
        <button
          type="button"
          onClick={() => void shareQr()}
          className={buttonClass('primary', 'mt-4 w-full')}
        >
          <QrCode aria-hidden size={20} />
          Share QR code<span className="sr-only"> with {name}</span>
        </button>
      )}
      {shareFailed && (
        <p role="alert" className="mt-2 text-footnote text-danger">
          The QR code couldn’t be shared. Send the WhatsApp message instead.
        </p>
      )}
      <a
        href={uri}
        className={buttonClass(
          canShare ? 'secondary' : 'primary',
          `${canShare ? 'mt-2' : 'mt-4'} w-full`,
        )}
      >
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
