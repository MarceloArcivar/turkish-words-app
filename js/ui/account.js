// Account block in the data panel. Optional: nothing else in the app waits
// on it, and no words are sent anywhere yet — sign-in and a connection test
// only. All server calls go through ../supabase.js.
import { signIn, signOut, getUser, onAuthChange, countMyWords } from '../supabase.js';
import { escapeHtml } from './format.js';

function signedOutHtml() {
  return `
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

function signedInHtml(user) {
  return `
    <p class="field-hint account-who">Signed in as <strong>${escapeHtml(user.email ?? '')}</strong></p>
    <div class="form-actions">
      <button type="button" class="btn-outline" id="account-test">Test connection</button>
      <button type="button" class="btn-quiet" id="account-signout">Sign out</button>
    </div>
    <p id="account-test-result" class="field-hint" role="status">Test only: counts your words on the server. Nothing is synced yet.</p>
  `;
}

export async function renderAccount(root) {
  let shownUserId;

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
      const { user, error } = await signIn(email.value.trim(), password.value);
      if (error) {
        submit.disabled = false;
        submit.textContent = 'Sign in';
        errorEl.textContent = error;
        errorEl.hidden = false;
        return;
      }
      show(user);
    });
  }

  function wireSignedIn() {
    const testBtn = root.querySelector('#account-test');
    const result = root.querySelector('#account-test-result');
    root.querySelector('#account-signout').addEventListener('click', async () => {
      await signOut();
      show(null);
    });
    testBtn.addEventListener('click', async () => {
      testBtn.disabled = true;
      result.classList.remove('warning-text');
      result.textContent = 'Testing…';
      const { count, error } = await countMyWords();
      testBtn.disabled = false;
      if (error) {
        result.textContent = `Test failed: ${error}`;
        result.classList.add('warning-text');
        return;
      }
      result.textContent = `Test passed: the server has ${count} word${count === 1 ? '' : 's'} for you.`;
    });
  }

  function show(user) {
    const id = user?.id ?? null;
    if (id === shownUserId) return;
    shownUserId = id;
    root.innerHTML = user ? signedInHtml(user) : signedOutHtml();
    if (user) wireSignedIn();
    else wireSignedOut();
  }

  show(await getUser());

  // Keeps the block honest if the session ends elsewhere (expired refresh
  // token, sign-out in another tab). Stops listening once the panel has been
  // re-rendered away.
  const unsubscribe = onAuthChange(user => {
    if (!root.isConnected) {
      unsubscribe();
      return;
    }
    show(user);
  });
}
