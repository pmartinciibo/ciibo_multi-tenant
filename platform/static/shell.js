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
})();
