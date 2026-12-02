(() => {
  const $ = selector => document.querySelector(selector);
  let pendingAccount = null;

  async function api(url, options = {}) {
    const response = await fetch(url, {
      credentials: 'same-origin',
      ...options,
      headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) },
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Something went wrong. Please try again.');
    return result;
  }

  function showError(message) {
    $('#accountStatus').classList.add('hidden');
    $('#accountError').textContent = message;
    $('#accountError').classList.remove('hidden');
  }

  function clearMessages() {
    $('#accountError').classList.add('hidden');
    $('#accountStatus').classList.add('hidden');
  }

  function setView(view) {
    clearMessages();
    pendingAccount = null;
    $('#customerLoginForm').classList.toggle('hidden', view !== 'login');
    $('#registerStepContact').classList.toggle('hidden', view !== 'register');
    $('#registerStepProfile').classList.add('hidden');
    document.querySelectorAll('[data-account-view]').forEach(button => {
      const active = button.dataset.accountView === view;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
    });
  }

  function showCustomer(customer) {
    clearMessages();
    $('#customerLoginForm').classList.add('hidden');
    $('#registerStepContact').classList.add('hidden');
    $('#registerStepProfile').classList.add('hidden');
    document.querySelector('.account-tabs').classList.add('hidden');
    $('#customerProfile').classList.remove('hidden');
    $('#customerWelcome').textContent = `Welcome, ${customer.name}.`;
    $('#profileEmail').textContent = customer.email;
    $('#profilePhone').textContent = customer.phone;
    $('#profileGender').textContent = customer.gender || 'Not shared';
    $('#profileCity').textContent = customer.city || 'Not added';
  }

  document.querySelectorAll('[data-account-view]').forEach(button => {
    button.addEventListener('click', () => setView(button.dataset.accountView));
  });

  $('#customerLoginForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const button = form.querySelector('[type="submit"]');
    const values = new FormData(form);
    clearMessages();
    button.disabled = true;
    button.textContent = 'Signing in…';
    try {
      const { customer } = await api('/api/customer/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: values.get('identifier'), password: values.get('password') }),
      });
      showCustomer(customer);
      form.reset();
    } catch (error) {
      showError(error.message);
    } finally {
      button.disabled = false;
      button.innerHTML = 'Sign in <span>↗</span>';
    }
  });

  $('#customerContactForm').addEventListener('submit', event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const values = new FormData(form);
    pendingAccount = {
      email: values.get('email'),
      phone: values.get('phone'),
      password: values.get('password'),
    };
    clearMessages();
    $('#registerStepContact').classList.add('hidden');
    $('#registerStepProfile').classList.remove('hidden');
    $('#customerProfileForm').elements.name.focus();
  });

  $('#backToContact').addEventListener('click', () => {
    clearMessages();
    $('#registerStepProfile').classList.add('hidden');
    $('#registerStepContact').classList.remove('hidden');
  });

  $('#customerProfileForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    if (!pendingAccount) { setView('register'); return; }
    const values = new FormData(form);
    const button = form.querySelector('[type="submit"]');
    clearMessages();
    button.disabled = true;
    button.textContent = 'Creating your account…';
    try {
      const { customer } = await api('/api/customer/register', {
        method: 'POST',
        body: JSON.stringify({ ...pendingAccount, name: values.get('name'), gender: values.get('gender'), city: values.get('city') }),
      });
      pendingAccount = null;
      form.reset();
      $('#customerContactForm').reset();
      showCustomer(customer);
    } catch (error) {
      showError(error.message);
    } finally {
      button.disabled = false;
      button.innerHTML = 'Create my account <span>↗</span>';
    }
  });

  $('#customerLogout').addEventListener('click', async () => {
    try { await api('/api/customer/logout', { method: 'POST', body: '{}' }); }
    catch (error) { showError(error.message); return; }
    document.querySelector('.account-tabs').classList.remove('hidden');
    $('#customerProfile').classList.add('hidden');
    setView('login');
  });

  api('/api/customer/session')
    .then(({ authenticated, customer }) => { if (authenticated && customer) showCustomer(customer); })
    .catch(error => showError(error.message));
})();
