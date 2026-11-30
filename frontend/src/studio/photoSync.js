import {supabase} from '../lib/supabase';
import {safePhoto} from './profilePhoto';

// The existing private bucket allows owner-scoped inserts, reads and deletes.
// Immutable names also keep browser/CDN caches from serving an old portrait.
const initialVersion = '0000000000000000-original';
export function nextPhotoVersion(previous) {
  const stamp = Math.max(Date.now(), (parseInt(previous, 10) || 0) + 1);
  return `${String(stamp).padStart(16, '0')}-${crypto.randomUUID()}`;
}

export async function syncPhoto(owner, library, signal) {
  const bucket = supabase.storage.from('recording-audio');
  const folder = `${owner}/profile-photo`;
  const listing = await bucket.list(folder, {limit:1, sortBy:{column:'name', order:'desc'}});
  if (listing.error) throw listing.error;
  signal.throwIfAborted();
  const remote = listing.data[0]?.name;
  const local = safePhoto(library.artist.photo);
  const pending = library.pendingPhoto || (!remote && local && !library.photoVersion ? initialVersion : '');
  if (pending && (!remote || pending > remote)) {
    // An empty object represents explicit removal, even for an older offline browser.
    const upload = await bucket.upload(`${folder}/${pending}`, new Blob([local]));
    if (upload.error) throw upload.error;
    signal.throwIfAborted();
    if (remote) await bucket.remove([`${folder}/${remote}`]);
    return {photo:local, version:pending};
  }
  if (!remote || (!pending && remote === library.photoVersion)) return null;
  const download = await bucket.download(`${folder}/${remote}`);
  if (download.error) throw download.error;
  if (download.data.size > 400 * 1024) throw Error('Invalid account photo');
  const raw = await download.data.text();
  if (raw && !safePhoto(raw)) throw Error('Invalid account photo');
  return {photo:raw, version:remote};
}
