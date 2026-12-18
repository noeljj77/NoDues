import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { db } from '../../db/index.ts';
import { createDraftBill } from '../../db/bills.ts';

/** Starts a new typed bill and opens its items, replacing this page in history. */
export function StartManualBill() {
  const navigate = useNavigate();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void createDraftBill(db).then((billId) =>
      navigate(`/bills/${billId}/lines`, { replace: true }),
    );
  }, [navigate]);

  return null;
}
