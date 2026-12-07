// Sign-out button in the platform header. Runs on every page, platform or application.
(function () {
  var data = JSON.parse(document.getElementById('ciibo-bootstrap').textContent || '{}');
  document.addEventListener('click', function (event) {
    if (!event.target.closest('[data-logout]')) return;
    fetch((data.basePath || '') + '/api/v1/platform/auth/logout', {
      method: 'POST',
      headers: { 'X-CSRF-Token': data.csrfToken || '' },
      credentials: 'same-origin',
    }).finally(function () {
      window.location.href = (data.basePath || '') + '/';
    });
  });
})();
