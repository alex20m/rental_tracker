'use client';

/**
 * The browser's side of the API. Everything lives on the server, behind
 * the signed-in user, so it is shared between devices and between an
 * apartment's owners.
 */

import type {
  AcquisitionKind,
  ApartmentSettings,
  ApartmentView,
  CostCategory,
  InvestmentDetails,
  LoanYearSave,
  SaleDetails,
  PortfolioItem,
  RentStatus,
} from '@/lib/domain/types';
import type { ChecklistItem } from '@/lib/domain/apartmentChecklist';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0);
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  // A session that ended while the app was open: every screen's answer is the
  // same. A full navigation, not a router push, so nothing of the signed-out
  // account's state survives in memory.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  if (res.status === 401) window.location.assign('/sign-in');
  if (!res.ok) throw new ApiError(data.error ?? `Request failed (${res.status})`, res.status);
  return data as T;
}

const apt = (id: string) => `/api/apartments/${encodeURIComponent(id)}`;

export type CostInput = { date: string; category: CostCategory; description: string; amount: number };
export type AcquisitionInput = { date: string; kind: AcquisitionKind; description: string; amount: number };
export type RentInput = { status: RentStatus; amount: number; receivedDate: string; note: string };
export type RecurringInput =
  | { kind: 'cost'; category: CostCategory; description: string; amount: number; dayOfMonth: number; firstMonth: string }
  | { kind: 'rent'; description: string; amount: number; dayOfMonth: number; firstMonth: string };
export type RecurringPatch = { category?: CostCategory; description: string; amount: number; dayOfMonth: number };

/** Repeat what is being registered every month, on `repeatDayOfMonth` (1–28). */
export type Repeat = { repeatMonthly?: true; repeatDayOfMonth?: number };

export const api = {
  me: () => call<{ userId: string; name: string; email: string; emailVerified: boolean }>('GET', '/api/me'),
  portfolio: () => call<{ apartments: PortfolioItem[]; emailVerified: boolean }>('GET', '/api/apartments'),
  apartment: (id: string) => call<ApartmentView>('GET', apt(id)),
  createApartment: (settings: Partial<ApartmentSettings>) => call<{ id: string }>('POST', '/api/apartments', settings),
  updateSettings: (id: string, patch: Partial<ApartmentSettings>) => call('PATCH', apt(id), patch),
  deleteApartment: (id: string) => call('DELETE', apt(id)),
  /** Replaces the checklist every owner of the apartment shares. */
  setChecklist: (id: string, items: ChecklistItem[]) => call('PUT', `${apt(id)}/checklist`, { items }),

  putRent: (id: string, month: string, rent: RentInput & Repeat) =>
    call('PUT', `${apt(id)}/rents/${month}`, rent),
  deleteRent: (id: string, month: string) => call('DELETE', `${apt(id)}/rents/${month}`),

  createCost: (id: string, cost: CostInput & Repeat) => call<{ id: string }>('POST', `${apt(id)}/costs`, cost),
  updateCost: (id: string, costId: string, cost: CostInput) => call('PUT', `${apt(id)}/costs/${costId}`, cost),
  deleteCost: (id: string, costId: string) => call('DELETE', `${apt(id)}/costs/${costId}`),
  receiptUrl: (id: string, costId: string) => `${apt(id)}/costs/${costId}/receipt`,
  putReceipt: (id: string, costId: string, dataUrl: string) => call('PUT', `${apt(id)}/costs/${costId}/receipt`, { dataUrl }),
  deleteReceipt: (id: string, costId: string) => call('DELETE', `${apt(id)}/costs/${costId}/receipt`),

  /** The purchase, or the sale: one whole or the other. */
  saveSale: (id: string, part: Pick<SaleDetails, 'purchaseDate' | 'purchasePrice'> | Pick<SaleDetails, 'saleDate' | 'salePrice' | 'saleCosts'>) =>
    call('PATCH', `${apt(id)}/sale`, part),
  createAcquisition: (id: string, cost: AcquisitionInput) => call<{ id: string }>('POST', `${apt(id)}/acquisition`, cost),
  updateAcquisition: (id: string, costId: string, cost: AcquisitionInput) =>
    call('PUT', `${apt(id)}/acquisition/${costId}`, cost),
  deleteAcquisition: (id: string, costId: string) => call('DELETE', `${apt(id)}/acquisition/${costId}`),
  acquisitionPhotoUrl: (id: string, costId: string) => `${apt(id)}/acquisition/${costId}/photo`,
  putAcquisitionPhoto: (id: string, costId: string, dataUrl: string) => call('PUT', `${apt(id)}/acquisition/${costId}/photo`, { dataUrl }),
  deleteAcquisitionPhoto: (id: string, costId: string) => call('DELETE', `${apt(id)}/acquisition/${costId}/photo`),
  /** The viewer's own photo of their purchase, the deed of sale. */
  purchasePhotoUrl: (id: string) => `${apt(id)}/sale/purchase-photo`,
  putPurchasePhoto: (id: string, dataUrl: string) => call('PUT', `${apt(id)}/sale/purchase-photo`, { dataUrl }),
  deletePurchasePhoto: (id: string) => call('DELETE', `${apt(id)}/sale/purchase-photo`),

  /** The viewer's own loan at the purchase and estimated value of their part. */
  saveInvestment: (id: string, details: InvestmentDetails) => call('PUT', `${apt(id)}/investment`, details),
  /** One year of the viewer's own loan, from the bank's statement; saving it empty removes it. */
  saveLoanYear: (id: string, year: number, loan: LoanYearSave) =>
    call('PUT', `${apt(id)}/investment/loan/${year}`, loan),

  createRecurring: (id: string, entry: RecurringInput) => call<{ id: string }>('POST', `${apt(id)}/recurring`, entry),
  updateRecurring: (id: string, entryId: string, patch: RecurringPatch) => call('PUT', `${apt(id)}/recurring/${entryId}`, patch),
  deleteRecurring: (id: string, entryId: string) => call('DELETE', `${apt(id)}/recurring/${entryId}`),

  invite: (id: string, email: string, sharePct: number) => call<{ id: string; emailSent: boolean }>('POST', `${apt(id)}/invites`, { email, sharePct }),
  revokeInvite: (id: string, inviteId: string) => call('DELETE', `${apt(id)}/invites/${inviteId}`),
  setShares: (
    id: string,
    shares: { owners: { userId: string; sharePct: number }[]; invites: { id: string; sharePct: number }[] },
  ) => call('PUT', `${apt(id)}/shares`, shares),
  removeOwner: (id: string, userId: string) => call('DELETE', `${apt(id)}/owners/${encodeURIComponent(userId)}`),

  deleteAccount: () => call('DELETE', '/api/me'),

};

/** A receipt photo as bytes, for the declaration zip. Undefined if there is none. */
export const fetchReceipt = (id: string, costId: string) => fetchPhoto(api.receiptUrl(id, costId));

/** A stored photo as bytes, with the file extension of its type. Undefined if there is none. */
export async function fetchPhoto(url: string): Promise<{ data: ArrayBuffer; extension: string } | undefined> {
  const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) return undefined;
  const type = res.headers.get('content-type')!;
  const extension = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg';
  return { data: await res.arrayBuffer(), extension };
}

/**
 * Shrink a photo to max 2000px JPEG so receipts stay small to upload and store
 * while small print (VAT lines, references) stays legible.
 * Rejects when the file is not an image the browser can decode.
 */
export async function compressImage(file: File, maxSize = 2000, quality = 0.85): Promise<string> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
