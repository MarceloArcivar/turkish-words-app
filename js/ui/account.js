// Account block in the data panel: sign-in, sync status, and the two
// questions sync can ask. Signing in is optional. Everything here goes
// through ../sync.js; nothing waits on the network except the buttons that
// say so.
import {
  acceptUpload,
  declineAndSignOut,
  eraseAndContinue,
  getSyncState,
  onSyncState,
  requestSync,
  signIn,
  signOut
} from '../sync.js';
import { escapeHtml, plural } from './format.js';

const REFRESH_MS = 30000;

// Outlives a redraw of the panel: shown under the sign-in form after a
// sign-out that left changes behind, until the next sign-in.
let signOutNotice = '';

function timeAgo(iso, now) {
  const minutes = Math.floor((now - Date.parse(iso)) / 60000);
  if (!(minutes >= 1)) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${plural(hours, 'hour')} ago`;
  return `${plural(Math.floor(hours / 24), 'day')} ago`;
}

function statusText(state) {
  if (state.kind === 'syncing') return 'Syncing…';
  if (state.kind === 'offline') return 'Offline';
  if (state.kind === 'error') return `Couldn't sync: ${state.error}`;
  return state.lastSyncedAt ? `Synced ${timeAgo(state.lastSyncedAt, Date.now())}` : 'Not synced yet';
}

function viewKey(state) {
  if (!state.user) return 'signed-out';
  return state.decision ? `decision-${state.decision.type}` : 'signed-in';
}

function whoHtml(user) {
  return `<p class="field-hint account-who">Signed in as <strong>${escapeHtml(user.email ?? '')}</strong></p>`;
}

function signedOutHtml() {
  return `
    <p class="account-lead">Sign in to sync across your devices.</p>
    <p id="signout-notice" class="field-hint warning-text" hidden></p>
    <form class="account-form" id="signin-form" novalidate>
      <label class="field">
        <span class="field-label">Email</span>
        <input id="signin-email" name="email" type="email" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" required>
      </label>
      <label class="field">
        <span class="field-label">Password</span>
        <input id="signin-password" name="password" type="password" autocomplete="current-password" required>
      </label>
      <p id="signin-error" class="field-hint warning-text" role="alert" hidden></p>
      <div class="form-actions">
        <button type="submit" class="btn-primary" id="signin-submit">Sign in</button>
      </div>
    </form>
  `;
}

function signedInHtml(state) {
  return `
    ${whoHtml(state.user)}
    <p id="sync-status" class="account-status" role="status"></p>
    <div class="form-actions">
      <button type="button" class="btn-outline" id="sync-now">Sync now</button>
      <button type="button" class="btn-quiet" id="account-signout">Sign out</button>
    </div>
  `;
}

function uploadHtml(state) {
  const { count, skipped } = state.decision;
  const question =
    count > 0
      ? `Upload ${plural(count, 'word')} to your account?`
      : `All ${plural(skipped, 'word')} on this device ${skipped === 1 ? 'is' : 'are'} already in your account.`;
  return `
    ${whoHtml(state.user)}
    <p class="account-lead">${question}</p>
    ${skipped && count > 0 ? `<p class="field-hint">${plural(skipped, 'word')} already in your account will be skipped.</p>` : ''}
    <p class="field-hint">Your account's words will come to this device too.</p>
    <p id="decision-error" class="field-hint warning-text" role="alert" hidden></p>
    <div class="form-actions">
      <button type="button" class="btn-primary" id="decision-yes">${count > 0 ? 'Upload' : 'Continue'}</button>
      <button type="button" class="btn-quiet" id="decision-no">Not now</button>
    </div>
  `;
}

function otherAccountHtml(state) {
  const { unsynced } = state.decision;
  return `
    ${whoHtml(state.user)}
    <div class="danger-panel">
      <p>This device has words from another account. Erase them from this device first?</p>
      ${unsynced ? `<p class="warning-text">${plural(unsynced, 'change')} from that account ${unsynced === 1 ? 'was' : 'were'} never synced and will be lost.</p>` : ''}
      <button type="button" class="btn-outline" id="decision-export">Export a backup first</button>
      <div class="form-actions">
        <button type="button" class="btn-danger" id="decision-yes">Erase and continue</button>
        <button type="button" class="btn-quiet" id="decision-no">Cancel</button>
      </div>
    </div>
  `;
}

export function renderAccount(root, { onExport } = {}) {
  let shownKey = null;

  function wireSignedOut() {
    const form = root.querySelector('#signin-form');
    const email = root.querySelector('#signin-email');
    const password = root.querySelector('#signin-password');
    const errorEl = root.querySelector('#signin-error');
    const submit = root.querySelector('#signin-submit');

    form.addEventListener('submit', async e => {
      e.preventDefault();
      errorEl.hidden = true;
      if (!email.value.trim() || !password.value) {
        errorEl.textContent = 'Enter your email and password.';
        errorEl.hidden = false;
        return;
      }
      submit.disabled = true;
      submit.textContent = 'Signing in…';
      const { error } = await signIn(email.value.trim(), password.value);
      if (!root.isConnected) return;
      if (error) {
        submit.disabled = false;
        submit.textContent = 'Sign in';
        errorEl.textContent = error;
        errorEl.hidden = false;
        return;
      }
      signOutNotice = '';
    });
  }

  function wireSignedIn() {
    root.querySelector('#sync-now').addEventListener('click', () => {
      requestSync();
    });
    const signOutBtn = root.querySelector('#account-signout');
    signOutBtn.addEventListener('click', async () => {
      signOutBtn.disabled = true;
      signOutBtn.textContent = 'Signing out…';
      const { warning } = await signOut();
      signOutNotice = warning ?? '';
      update(getSyncState());
    });
  }

  function wireDecision(type) {
    const yes = root.querySelector('#decision-yes');
    const no = root.querySelector('#decision-no');
    yes.addEventListener('click', async () => {
      yes.disabled = true;
      no.disabled = true;
      if (type === 'upload') await acceptUpload();
      else await eraseAndContinue();
    });
    no.addEventListener('click', async () => {
      yes.disabled = true;
      no.disabled = true;
      await declineAndSignOut();
    });
    root.querySelector('#decision-export')?.addEventListener('click', () => onExport?.());
  }

  function update(state) {
    const key = viewKey(state);
    if (key !== shownKey) {
      shownKey = key;
      if (key === 'signed-out') root.innerHTML = signedOutHtml();
      else if (key === 'signed-in') root.innerHTML = signedInHtml(state);
      else if (key === 'decision-upload') root.innerHTML = uploadHtml(state);
      else root.innerHTML = otherAccountHtml(state);

      if (key === 'signed-out') wireSignedOut();
      else if (key === 'signed-in') wireSignedIn();
      else wireDecision(state.decision.type);
    }

    const status = root.querySelector('#sync-status');
    if (status) {
      status.textContent = statusText(state);
      status.classList.toggle('warning-text', state.kind === 'error');
      root.querySelector('#sync-now').disabled = state.kind === 'syncing';
    }

    const notice = root.querySelector('#signout-notice');
    if (notice) {
      notice.textContent = signOutNotice;
      notice.hidden = !signOutNotice;
    }

    const decisionError = root.querySelector('#decision-error');
    if (decisionError) {
      decisionError.textContent = state.error ?? '';
      decisionError.hidden = !state.error;
      const busy = state.kind === 'syncing';
      const yes = root.querySelector('#decision-yes');
      yes.disabled = busy;
      root.querySelector('#decision-no').disabled = busy;
      if (state.decision.type === 'upload') yes.textContent = busy ? 'Uploading…' : state.decision.count > 0 ? 'Upload' : 'Continue';
    }
  }

  update(getSyncState());

  // Stops listening, and stops the clock that keeps "2 min ago" true, once
  // the panel has been redrawn away.
  const unsubscribe = onSyncState(state => {
    if (!root.isConnected) return stop();
    update(state);
  });
  const timer = setInterval(() => {
    if (!root.isConnected) return stop();
    update(getSyncState());
  }, REFRESH_MS);
  function stop() {
    unsubscribe();
    clearInterval(timer);
  }
}
