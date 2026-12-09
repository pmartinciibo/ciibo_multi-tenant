// The header's Logout button. Runs on every page, platform or application.
// Logout asks first in a modal (never the browser's confirm), then signs out and returns to sign-in.
(function () {
  var data = JSON.parse(document.getElementById('ciibo-bootstrap').textContent || '{}');

  function logout() {
    fetch((data.basePath || '') + '/api/v1/platform/auth/logout', {
      method: 'POST',
      headers: { 'X-CSRF-Token': data.csrfToken || '' },
      credentials: 'same-origin',
    }).finally(function () {
      window.location.href = (data.basePath || '') + '/';
    });
  }

  function confirmLogout() {
    var dialog = document.createElement('dialog');
    dialog.className = 'modal modal-confirm';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'logout-title');
    dialog.innerHTML =
      '<h3 id="logout-title">Log out</h3>' +
      '<p class="modal-message">Log out of this account? You will need a new code to sign in again.</p>' +
      '<div class="modal-actions">' +
      '<button type="button" class="btn btn-secondary" data-cancel>Cancel</button>' +
      '<button type="button" class="btn btn-primary" data-ok>Logout</button>' +
      '</div>';
    document.body.appendChild(dialog);
    var close = function () {
      dialog.close();
      dialog.remove();
    };
    dialog.addEventListener('cancel', function (event) {
      event.preventDefault();
      close();
    });
    dialog.querySelector('[data-cancel]').addEventListener('click', close);
    dialog.querySelector('[data-ok]').addEventListener('click', function (event) {
      event.target.disabled = true;
      logout();
    });
    dialog.showModal();
  }

  document.addEventListener('click', function (event) {
    if (event.target.closest('[data-logout]')) confirmLogout();
  });

  // The header's "← Back to …" returns to the page you came through, never to one you did not visit.
  // Each tab keeps a trail of the pages it went through (sessionStorage): following a link adds the page,
  // returning to a page on the trail (Back, the browser's back, a breadcrumb) cuts the trail there, and the
  // dashboard starts it over. Opened with no trail (a typed URL or a new tab), the server's Back stays:
  // the page one step up.
  var TRAIL_KEY = 'ciibo.trail';
  var home = (data.basePath || '') + '/';
  var here = { key: location.pathname, path: location.pathname + location.search, label: '' };

  function readTrail() {
    try {
      var trail = JSON.parse(sessionStorage.getItem(TRAIL_KEY) || '[]');
      return Array.isArray(trail) ? trail : [];
    } catch (e) {
      return [];
    }
  }

  function saveTrail(trail) {
    var heading = document.getElementById('page-title');
    trail[trail.length - 1].label = here.key === home ? 'Dashboard' : (heading && heading.textContent.trim()) || 'previous page';
    try {
      sessionStorage.setItem(TRAIL_KEY, JSON.stringify(trail));
    } catch (e) { /* storage full or blocked: Back keeps the server's one step up */ }
  }

  function navigationType() {
    var entry = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    return entry ? entry.type : 'navigate';
  }

  function cameFrom(key) {
    if (!document.referrer) return false;
    try {
      var from = new URL(document.referrer);
      return from.origin === location.origin && from.pathname === key;
    } catch (e) {
      return false;
    }
  }

  var trail = null;

  function track(type) {
    trail = readTrail();
    var top = trail[trail.length - 1];
    var onTrail = -1;
    for (var i = 0; i < trail.length; i++) if (trail[i].key === here.key) onTrail = i;

    if (here.key === home) trail = [here];
    else if (onTrail >= 0) trail = trail.slice(0, onTrail + 1); // back on a page already passed through
    else if (top && (cameFrom(top.key) || type === 'back_forward')) trail.push(here);
    else trail = [here];
    trail[trail.length - 1].path = here.path;
    saveTrail(trail);

    var previous = trail[trail.length - 2];
    var button = document.getElementById('back-button');
    var label = document.getElementById('back-label');
    if (previous && button && label) {
      button.href = previous.path;
      label.textContent = previous.label;
      button.setAttribute('data-trail', '');
    }
  }

  if (data.user) {
    track(navigationType());
    // Labels come from each page's heading as it stands when you leave it (records load after the page).
    window.addEventListener('pagehide', function () { saveTrail(trail); });
    // A page restored from the browser's back/forward cache does not run its scripts again.
    window.addEventListener('pageshow', function (event) { if (event.persisted) track('back_forward'); });
  }
})();
