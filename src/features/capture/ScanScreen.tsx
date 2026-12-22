import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  Camera,
  Crop,
  FileWarning,
  Images,
  Keyboard,
  Lock,
  ScanSearch,
  Sun,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { db } from '../../db/index.ts';
import { createScannedBill } from '../../db/bills.ts';
import { parseBill } from '../../parser/index.ts';
import {
  OcrError,
  readBillPhoto,
  readerReady,
  type OcrErrorCode,
  type OcrProgress,
} from '../../ocr/index.ts';
import { Screen } from '../../ui/Screen.tsx';
import { EmptyState } from '../../ui/EmptyState.tsx';
import { buttonClass } from '../../ui/button.ts';
import { useSyncState } from '../../sync/controller.ts';
import { AdjustPhoto } from './AdjustPhoto.tsx';
import { editPhoto } from './editPhoto.ts';

type ScanState =
  | { kind: 'pick' }
  | { kind: 'reading'; photo: Blob; photoUrl: string; progress: OcrProgress }
  | { kind: 'adjust'; photo: Blob }
  | { kind: 'error'; code: OcrErrorCode | 'empty'; message: string; photo: Blob };

const MB = 1024 * 1024;
/** The longest side of the photo kept with a bill: sharp enough to zoom in on. */
const STORED_SIDE = 2000;

function stageText({ stage, done, total, unit }: OcrProgress): { title: string; detail?: string } {
  switch (stage) {
    case 'preparing':
      return { title: 'Straightening the photo' };
    case 'downloading':
      return {
        title: 'Getting the bill reader ready',
        detail:
          unit === 'bytes' && total
            ? `${((done ?? 0) / MB).toFixed(1)} of ${(total / MB).toFixed(1)} MB · only on your first scan`
            : 'Only on your first scan',
      };
    case 'finding':
      return { title: 'Finding the text' };
    case 'reading':
      return {
        title: 'Reading the bill',
        detail:
          unit === 'lines' && total
            ? `Line ${String(Math.min((done ?? 0) + 1, total))} of ${String(total)}`
            : undefined,
      };
  }
}

function ProgressBar({ progress }: { progress: OcrProgress }) {
  const fraction =
    progress.total && progress.done !== undefined
      ? Math.min(1, progress.done / progress.total)
      : null;
  return (
    <div
      role="progressbar"
      aria-label="Reading progress"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={fraction === null ? undefined : Math.round(fraction * 100)}
      className="h-1.5 overflow-hidden rounded-full bg-fill-strong"
    >
      {fraction === null ? (
        <div className="progress-slide h-full w-1/4 rounded-full bg-accent" />
      ) : (
        <div
          className="h-full origin-left rounded-full bg-accent transition-transform duration-300 ease-ios"
          style={{ transform: `scaleX(${String(fraction)})` }}
        />
      )}
    </div>
  );
}

/** A file picker styled as a button: the label is what's tapped, the input stays reachable by keyboard. */
function PhotoButton({
  icon: Icon,
  variant,
  capture,
  onPick,
  children,
}: {
  icon: LucideIcon;
  variant: 'primary' | 'secondary';
  capture?: boolean;
  onPick: (file: File) => void;
  children: ReactNode;
}) {
  const handle = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Clear it so picking the same photo again still counts as a change.
    event.target.value = '';
    if (file) onPick(file);
  };
  return (
    <label
      className={buttonClass(
        variant,
        'w-full has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent',
      )}
    >
      <Icon aria-hidden size={20} />
      {children}
      <input
        type="file"
        accept="image/*"
        capture={capture ? 'environment' : undefined}
        onChange={handle}
        className="sr-only"
      />
    </label>
  );
}

const tips: { icon: LucideIcon; text: string }[] = [
  { icon: ScanSearch, text: 'Fit the whole bill in, from the name at the top to the total.' },
  { icon: Sun, text: 'Find good light and avoid the glare of a flash.' },
  { icon: Camera, text: 'Hold the phone straight above the bill, laid flat.' },
];

const errorScreens: Record<
  OcrErrorCode | 'empty',
  { icon: LucideIcon; title: string; retry: string } | null
> = {
  offline: { icon: WifiOff, title: 'Connect to the internet once', retry: 'Try again' },
  unreadable: {
    icon: FileWarning,
    title: 'NoDues can’t open that file',
    retry: 'Choose another photo',
  },
  failed: {
    icon: FileWarning,
    title: 'NoDues couldn’t read this bill',
    retry: 'Try another photo',
  },
  empty: { icon: ScanSearch, title: 'No text found on this photo', retry: 'Take another photo' },
  cancelled: null,
};

export function ScanScreen() {
  const navigate = useNavigate();
  const [state, setState] = useState<ScanState>({ kind: 'pick' });
  const [firstScan, setFirstScan] = useState(false);
  const reading = useRef<AbortController | null>(null);
  const { account, backupPhotos } = useSyncState();
  const photoUrl = state.kind === 'reading' ? state.photoUrl : null;

  useEffect(() => {
    let live = true;
    void readerReady().then((ready) => {
      if (live) setFirstScan(!ready);
    });
    return () => {
      live = false;
      // Leaving the screen stops reading straight away.
      reading.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!photoUrl) return;
    return () => {
      URL.revokeObjectURL(photoUrl);
    };
  }, [photoUrl]);

  async function read(file: Blob) {
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    const stopped = () => controller.signal.aborted;
    setState({
      kind: 'reading',
      photo: file,
      photoUrl: URL.createObjectURL(file),
      progress: { stage: 'preparing' },
    });
    try {
      const ocr = await readBillPhoto(file, {
        signal: controller.signal,
        onProgress: (progress) => {
          setState((s) => (s.kind === 'reading' ? { ...s, progress } : s));
        },
      });
      if (stopped()) return;
      if (ocr.lines.length === 0) {
        setState({
          kind: 'error',
          code: 'empty',
          message: 'Make sure the whole bill is in the photo, flat and in good light.',
          photo: file,
        });
        return;
      }
      const stored = await editPhoto(file, { maxSide: STORED_SIDE }).catch(() => file);
      if (stopped()) return;
      const billId = await createScannedBill(
        db,
        { blob: stored, width: ocr.width, height: ocr.height },
        ocr,
        parseBill(ocr.lines),
      );
      await navigate(`/bills/${billId}/lines`, { replace: true });
    } catch (error) {
      if (stopped()) return;
      if (!(error instanceof OcrError))
        console.error(`Reading the bill failed: ${String(error)}`, error);
      const ocrError =
        error instanceof OcrError
          ? error
          : new OcrError('failed', 'Something went wrong while reading this bill.');
      setState({ kind: 'error', code: ocrError.code, message: ocrError.message, photo: file });
    } finally {
      if (reading.current === controller) reading.current = null;
    }
  }

  const pick = (file: File) => void read(file);
  const adjustButton = (photo: Blob) => (
    <button
      type="button"
      className={buttonClass('secondary', 'w-full px-3 whitespace-nowrap')}
      onClick={() => {
        reading.current?.abort();
        setState({ kind: 'adjust', photo });
      }}
    >
      <Crop aria-hidden size={20} />
      Rotate or crop
    </button>
  );

  const typeInstead = (
    <Link to="/new/manual" replace className={buttonClass('plain', 'w-full')}>
      <Keyboard aria-hidden size={20} />
      Type the bill instead
    </Link>
  );

  if (state.kind === 'adjust') {
    const { photo } = state;
    return (
      <AdjustPhoto
        photo={photo}
        onDone={(edited) => void read(edited)}
        onError={() => {
          setState({
            kind: 'error',
            code: 'unreadable',
            message: 'This file couldn’t be opened as a photo.',
            photo,
          });
        }}
      />
    );
  }

  if (state.kind === 'reading') {
    const { title, detail } = stageText(state.progress);
    return (
      <Screen
        title="Reading the bill"
        back={{ to: '/', label: 'Bills' }}
        footer={
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className={buttonClass('secondary', 'px-3 whitespace-nowrap')}
              onClick={() => {
                reading.current?.abort();
                setState({ kind: 'pick' });
              }}
            >
              Stop reading
            </button>
            {adjustButton(state.photo)}
          </div>
        }
      >
        <div className="relative mx-auto max-w-sm overflow-hidden rounded-card bg-black">
          <img
            src={state.photoUrl}
            alt="The bill being read"
            className="max-h-[52dvh] w-full object-contain"
          />
          <div
            aria-hidden
            className="scan-sweep pointer-events-none absolute inset-x-0 top-0 h-2/5"
          />
        </div>
        <div role="status" aria-live="polite" className="mx-auto mt-6 max-w-sm">
          <p className="text-title-3 font-semibold">{title}</p>
          <p className="mt-1 min-h-[1.33em] text-subhead text-label-2 money">{detail ?? ''}</p>
        </div>
        <div className="mx-auto mt-3 max-w-sm">
          <ProgressBar progress={state.progress} />
        </div>
      </Screen>
    );
  }

  if (state.kind === 'error') {
    const screen = errorScreens[state.code] ?? errorScreens.failed;
    if (screen) {
      const retryPhoto = state.code === 'offline' ? state.photo : null;
      return (
        <Screen title="Scan a bill" back={{ to: '/', label: 'Bills' }}>
          <EmptyState
            icon={screen.icon}
            title={screen.title}
            actions={
              <>
                {retryPhoto ? (
                  <button
                    type="button"
                    className={buttonClass('primary', 'w-full')}
                    onClick={() => void read(retryPhoto)}
                  >
                    {screen.retry}
                  </button>
                ) : (
                  <PhotoButton icon={Camera} variant="primary" capture onPick={pick}>
                    {screen.retry}
                  </PhotoButton>
                )}
                {(state.code === 'empty' || state.code === 'failed') && adjustButton(state.photo)}
                {typeInstead}
              </>
            }
          >
            {state.message}
          </EmptyState>
        </Screen>
      );
    }
  }

  return (
    <Screen
      title="Scan a bill"
      back={{ to: '/', label: 'Bills' }}
      footer={
        <div className="flex flex-col gap-3">
          <PhotoButton icon={Camera} variant="primary" capture onPick={pick}>
            Take a photo
          </PhotoButton>
          <PhotoButton icon={Images} variant="secondary" onPick={pick}>
            Choose from Photos
          </PhotoButton>
        </div>
      }
    >
      <ul className="divide-y divide-separator overflow-hidden rounded-card bg-surface">
        {tips.map(({ icon: Icon, text }) => (
          <li key={text} className="flex items-center gap-3.5 px-4 py-3.5">
            <Icon aria-hidden size={22} className="shrink-0 text-accent" />
            <span className="text-body text-pretty">{text}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex gap-2 px-4 text-footnote text-label-2">
        <Lock aria-hidden size={14} className="mt-0.5 shrink-0" />
        <span>
          NoDues reads the photo on this phone.{' '}
          {account && backupPhotos
            ? 'It’s then backed up privately to your account.'
            : 'It’s never uploaded.'}
          {firstScan &&
            ' Your first scan downloads the bill reader (about 27 MB) once; after that, scanning works offline.'}
        </span>
      </p>
      <div className="mt-6">{typeInstead}</div>
    </Screen>
  );
}
