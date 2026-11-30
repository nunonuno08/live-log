import { state, photoCount, allPhotos, replaceAll } from '../store.js';
import { esc, toast, today, blobToDataUrl, shareOrDownload, getTheme, setTheme } from '../util.js';
import { status, statusEvents, signIn, signUp, signOut, syncNow, pendingCount } from '../sync.js';
import { spotifyAvailable, spotifyConnected, disconnectSpotify } from '../spotify.js';
import { nav } from '../nav.js';
import { exportShareFile, importShareFile } from '../transfer.js';

export const VERSION = '0.13.1';
const BACKUP_KEY = 'livelog-last-backup';

// Hidden tools for sharing lives with a friend; opened by tapping the version 5 times and
// kept open until the app is closed.
let toolsOpen = false;
let taps = 0;
let lastTap = 0;

const toolsHtml = () => `<section class="card" id="tools">
    <h2>共有ツール</h2>
    <p class="hint">ライブの記録を友達と分け合えます。書き出したファイルには、メモと写真は入りません。</p>
    <button class="wide" data-act="share-export">ライブを共有用に書き出す</button>
    <label class="wide btn">ほかの人の記録を取り込む<input type="file" accept=".json,application/json" hidden data-share-import></label>
    <p class="hint">取り込むときは、ファイルの中から自分も行ったライブを選べます。</p>
  </section>`;

/** Email / password form, shared with the first-launch screen. */
export const loginFormHtml = () => `<form id="login" onsubmit="return false">
    <label class="field"><span>メールアドレス</span><input type="email" name="email" autocomplete="email" inputmode="email" autocapitalize="off" autocorrect="off"></label>
    <label class="field"><span>パスワード（6文字以上）</span><input type="password" name="password" autocomplete="current-password"></label>
    <div class="btn-row"><button type="button" data-act="signup">新規登録</button><button type="button" class="primary" data-act="signin">ログイン</button></div>
    <p class="small danger" id="auth-error"></p>
  </form>`;

/** Logs in (or registers) with the form's values and runs the first sync. Resolves true on success. */
export async function submitLogin(form, act) {
  const email = form.email.value.trim();
  const password = form.password.value;
  const err = form.querySelector('#auth-error');
  if (!email || !password) {
    err.textContent = 'メールアドレスとパスワードを入力してください';
    return false;
  }
  form.querySelectorAll('button').forEach(b => (b.disabled = true));
  err.textContent = '';
  try {
    await (act === 'signup' ? signUp(email, password) : signIn(email, password));
    return true;
  } catch (e) {
    err.textContent = e.message;
    form.querySelectorAll('button').forEach(b => (b.disabled = false));
    return false;
  }
}

function cloudHtml() {
  if (status.state === 'signedOut') {
    return `<section class="card" id="cloud">
      <h2>クラウド同期</h2>
      <p class="hint">ログインすると記録と写真がクラウドにも保存され、機種変更しても同じアカウントでログインすれば元どおりになります。初めてログインしたときは、今このiPhoneにある記録がそのままアップロードされます（クラウドにも同じアーティスト・曲・会場があれば、自動で1つにまとめます）。</p>
      ${loginFormHtml()}
    </section>`;
  }
  const label = { idle: '同期済み', syncing: '同期中…', offline: 'オフライン（つながったら自動で同期します）', error: '同期できませんでした' }[status.state] || '';
  const pending = status.state === 'syncing' ? 0 : pendingCount();
  return `<section class="card" id="cloud">
    <h2>クラウド同期</h2>
    <p><b>${esc(status.email)}</b> でログイン中</p>
    <p class="small ${status.state === 'error' ? 'danger' : 'muted'}">${label}${status.lastSync ? ` · 最終同期 ${new Date(status.lastSync).toLocaleString('ja-JP')}` : ''}${status.error ? `<br>${esc(status.error)}` : ''}</p>
    ${pending ? `<p class="small danger">まだクラウドに保存されていない変更が ${pending}件 あります</p>` : ''}
    <div class="btn-row"><button type="button" data-act="sync">今すぐ同期</button><button type="button" class="txt" data-act="signout">ログアウト</button></div>
    <p class="hint">記録や編集をすると、数秒後に自動で同期されます。ほかの端末の変更は、アプリを開いたときに取り込みます。</p>
  </section>`;
}

const loggedIn = () => status.state !== 'signedOut';

// What "delete" does depends on whether this phone is syncing with the cloud.
function wipeHtml() {
  return loggedIn()
    ? `<h2>データの削除</h2>
      <p class="hint"><b>ログイン中のため、この端末とクラウドの両方から削除されます。</b><br>
      すべての記録と写真が消え、同じアカウントでログインしている他の端末からも消えます。元に戻せません。<br>
      この端末からだけ消したいときは、先にログアウトしてから削除してください（クラウドのデータは残り、次にログインすると戻ります）。</p>
      <button class="wide txt danger" data-act="wipe">すべてのデータを削除（クラウドも）</button>`
    : `<h2>データの削除</h2>
      <p class="hint">この端末に保存されている記録と写真を削除します。<br>
      ログインしていないので、クラウドのデータには影響しません（以前クラウドに保存したデータは残り、次にログインすると戻ります）。</p>
      <button class="wide txt danger" data-act="wipe">この端末のデータを削除</button>`;
}

export function render(view) {
  const last = Number(localStorage.getItem(BACKUP_KEY)) || 0;
  view.innerHTML = `
    <header class="top"><h1>設定</h1></header>

    ${cloudHtml()}

    ${
      spotifyAvailable()
        ? `<section class="card">
            <h2>Spotify</h2>
            <p class="small muted">${spotifyConnected() ? '接続済み。ライブ詳細のセトリからプレイリストを作れます。' : '未接続。ライブ詳細の「Spotify でプレイリストを作る」から接続できます。'}</p>
            ${spotifyConnected() ? '<button class="wide txt" data-act="spotify-off">Spotify との接続を解除</button>' : ''}
          </section>`
        : ''
    }

    <section class="card">
      <h2>データ</h2>
      <p>ライブ ${state.lives.size}本 · アーティスト ${state.artists.size}組 · 曲 ${state.songs.size}曲 · 会場 ${state.venues.size}か所 · 写真 <span id="ph-count">…</span>枚</p>
      <p class="hint">記録はこのiPhoneの中（このアプリ専用の保存領域）に保存されています。クラウド同期を使っていない場合、ホーム画面のアイコンを削除するとデータも消えるので注意してください。</p>
    </section>

    <section class="card">
      <h2>バックアップ</h2>
      <p class="hint">クラウド同期とは別に、手元にファイルとして保存しておくこともできます。</p>
      <p class="small muted">前回のバックアップ: ${last ? new Date(last).toLocaleString('ja-JP') : 'まだありません'}</p>
      <button class="wide primary" data-act="export">バックアップを保存</button>
      <label class="wide btn">バックアップから復元<input type="file" accept=".json,application/json" hidden data-import></label>
    </section>

    <section class="card">
      <h2>使い方のヒント</h2>
      <p class="hint">
        ・Safariで開き、共有ボタン →「ホーム画面に追加」でアプリとして使えます（Safariで開いたページとはデータが別々です）。<br>
        ・同じ曲や会場が2つに分かれてしまったら、曲・会場のページ右上の「⋯」から1つにまとめられます。<br>
        ・曲の候補とジャケット写真はiTunesの情報、アーティスト写真はDeezerの情報を使っています。
      </p>
    </section>

    <section class="card">
      <h2>表示</h2>
      <div class="seg">${[
        ['auto', '端末に合わせる'],
        ['light', 'ライト'],
        ['dark', 'ダーク'],
      ]
        .map(([k, label]) => `<button type="button" data-theme-set="${k}" class="${getTheme() === k ? 'on' : ''}">${label}</button>`)
        .join('')}</div>
    </section>

    <section class="card" id="wipe">${wipeHtml()}</section>

    ${toolsOpen ? toolsHtml() : ''}
    <p class="center muted small version" data-act="version">ライブ記録 v${VERSION}</p>`;

  photoCount().then(n => (view.querySelector('#ph-count').textContent = n));
  navigator.storage?.persisted?.().then(p => !p && navigator.storage.persist?.());

  const redrawCloud = () => {
    const el = view.querySelector('#cloud');
    // Don't wipe what the user is typing in the login form.
    if (el && !(status.state === 'signedOut' && el.querySelector('#login'))) el.outerHTML = cloudHtml();
    const wipe = view.querySelector('#wipe');
    if (wipe) wipe.innerHTML = wipeHtml();
  };
  statusEvents.addEventListener('change', redrawCloud);

  view.addEventListener('click', async e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if ((act === 'signin' || act === 'signup') && (await submitLogin(view.querySelector('#login'), act))) {
      toast(act === 'signup' ? '登録しました' : 'ログインしました');
      nav.rerender();
    }
    if (act === 'sync') syncNow();
    if (act === 'signout') await logout();
    if (act === 'spotify-off') {
      disconnectSpotify();
      nav.rerender();
    }
    if (act === 'export') await exportData();
    if (act === 'wipe') {
      const cloud = loggedIn();
      const what = cloud ? 'この端末とクラウドの両方から、すべての記録と写真' : 'この端末のすべての記録と写真';
      if (!confirm(`${what}を削除します。元に戻せません。よろしいですか？`)) return;
      if (!confirm(`本当に削除しますか？${cloud ? '\n（他の端末からも消えます）' : ''}\n（先にバックアップを保存することをおすすめします）`)) return;
      await replaceAll({}, { toCloud: cloud });
      toast(cloud ? '端末とクラウドから削除しました' : 'この端末から削除しました');
      nav.rerender();
    }
    const theme = e.target.closest('[data-theme-set]')?.dataset.themeSet;
    if (theme) {
      setTheme(theme);
      view.querySelectorAll('[data-theme-set]').forEach(b => b.classList.toggle('on', b.dataset.themeSet === theme));
    }
    // Hidden tools: tap the version 5 times in a row.
    if (act === 'version' && !toolsOpen) {
      const now = Date.now();
      taps = now - lastTap < 1500 ? taps + 1 : 1;
      lastTap = now;
      if (taps >= 5) {
        toolsOpen = true;
        e.target.closest('[data-act]').insertAdjacentHTML('beforebegin', toolsHtml());
        toast('共有ツールを表示しました');
      }
    }
    if (act === 'share-export') await exportShareFile().catch(err => toast(err.message));
  });
  view.addEventListener('change', async e => {
    if (e.target.matches('[data-share-import]') && e.target.files[0]) {
      const file = e.target.files[0];
      e.target.value = '';
      try {
        const n = await importShareFile(file);
        if (n) {
          toast(`${n}本のライブを取り込みました`);
          nav.rerender();
        }
      } catch (err) {
        toast(err.message);
      }
      return;
    }
    if (!e.target.matches('[data-import]') || !e.target.files[0]) return;
    await importData(e.target.files[0]);
    e.target.value = '';
  });

  return () => statusEvents.removeEventListener('change', redrawCloud);
}

// Unsaved changes stay on this phone and go up the next time the same account logs in.
async function logout() {
  if (pendingCount()) await syncNow();
  const n = pendingCount();
  const msg = n
    ? `まだクラウドに保存されていない変更が${n}件あります。\nログアウトしても記録はこのiPhoneに残り、次に同じアカウントでログインしたときに保存されます。\nログアウトしますか？`
    : 'ログアウトしますか？\n（このiPhoneの記録はそのまま残ります）';
  if (!confirm(msg)) return;
  await signOut();
  nav.rerender();
}

async function exportData() {
  toast('バックアップを作成中…');
  const photos = await allPhotos();
  const data = {
    app: 'livelog',
    version: 2,
    exportedAt: new Date().toISOString(),
    artists: [...state.artists.values()],
    lives: [...state.lives.values()],
    songs: [...state.songs.values()],
    venues: [...state.venues.values()],
    photos: await Promise.all(photos.map(async p => ({ id: p.id, data: await blobToDataUrl(p.blob) }))),
  };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  if (await shareOrDownload(blob, `live-backup-${today()}.json`)) {
    localStorage.setItem(BACKUP_KEY, String(Date.now()));
    nav.rerender();
  }
}

async function importData(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    return toast('ファイルを読み込めませんでした');
  }
  if (data?.app !== 'livelog' || !Array.isArray(data.lives) || !Array.isArray(data.artists)) {
    return toast('このアプリのバックアップファイルではありません');
  }
  const when = data.exportedAt ? new Date(data.exportedAt).toLocaleString('ja-JP') : '不明';
  const cloudNote = loggedIn() ? '\n（ログイン中のため、クラウドと他の端末のデータも置き換わります）' : '';
  if (!confirm(`${when} のバックアップ（ライブ${data.lives.length}本）を復元します。\n今のデータはすべて置き換えられます。よろしいですか？${cloudNote}`)) return;
  toast('復元中…');
  try {
    const photos = await Promise.all((data.photos || []).map(async p => ({ id: p.id, blob: await (await fetch(p.data)).blob() })));
    // Backups from the first version have no songs/venues; loading converts them.
    await replaceAll({ artists: data.artists, lives: data.lives, songs: data.songs || [], venues: data.venues || [], photos }, { toCloud: loggedIn() });
    toast('復元しました');
    nav.rerender();
  } catch (err) {
    toast('復元に失敗しました: ' + err.message);
  }
}
