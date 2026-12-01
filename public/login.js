(function () {
  var form = document.getElementById('form');
  var err = document.getElementById('err');
  var go = document.getElementById('go');
  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    err.classList.add('hidden');
    go.disabled = true;
    go.textContent = 'Signing in…';
    fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        email: document.getElementById('email').value,
        password: document.getElementById('password').value
      })
    })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (b) { return { ok: r.ok, body: b }; });
      })
      .then(function (res) {
        if (res.ok) { window.location.replace('/'); return; }
        err.textContent = res.body.error || 'Sign-in failed';
        err.classList.remove('hidden');
        document.getElementById('password').value = '';
      })
      .catch(function () {
        err.textContent = 'Network error. Please try again.';
        err.classList.remove('hidden');
      })
      .then(function () { go.disabled = false; go.textContent = 'Sign in'; });
  });
})();
