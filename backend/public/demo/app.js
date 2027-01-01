// Demo Shop behaviour. Kept simple and predictable so automation scripts can test it.
const $ = (id) => document.getElementById(id);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PRODUCTS = [['Blue mug', 299], ['Red mug', 349], ['Notebook', 120], ['Desk lamp', 1499], ['Laptop stand', 1899], ['Water bottle', 450]];

if ($('login-form')) {
  $('login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const email = $('email').value.trim();
    const password = $('password').value;
    if (!email) { $('login-error').textContent = 'Email is required'; return; }
    if (!password) { $('login-error').textContent = 'Password is required'; return; }
    if (['demo@qasaathi.local', 'demo@testpilot.dev'].includes(email.toLowerCase()) && password === 'Demo@123') {
      sessionStorage.setItem('demoUser', 'Demo User');
      location.href = 'dashboard.html';
    } else {
      $('login-error').textContent = 'Invalid email or password';
    }
  });
}
if ($('welcome')) {
  const user = sessionStorage.getItem('demoUser');
  if (!user) location.href = 'login.html';
  $('welcome').textContent = `Welcome, ${user}`;
  $('logout').addEventListener('click', () => { sessionStorage.removeItem('demoUser'); location.href = 'login.html'; });
}
if ($('register-form')) {
  $('register-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const errors = [];
    if ($('name').value.trim().length < 2) errors.push('Name must be at least 2 characters');
    if (!EMAIL.test($('reg-email').value.trim())) errors.push('Enter a valid email address');
    const pw = $('reg-password').value;
    if (pw.length < 8 || !/\d/.test(pw)) errors.push('Password must be at least 8 characters and contain a number');
    if (pw !== $('confirm').value) errors.push('Passwords do not match');
    if (!$('terms').checked) errors.push('You must accept the terms');
    $('register-errors').innerHTML = errors.map((x) => `<li>${x}</li>`).join('');
    $('register-success').textContent = errors.length ? '' : 'Account created successfully';
  });
}
if ($('product-list')) {
  const render = (q = '') => {
    const items = PRODUCTS.filter(([name]) => name.toLowerCase().includes(q.trim().toLowerCase()));
    $('product-list').innerHTML = items.map(([name, price]) => `<li data-testid="product">${name} — ₹${price}</li>`).join('');
    $('result-count').textContent = items.length ? `${items.length} product${items.length > 1 ? 's' : ''} found` : 'No products found';
  };
  $('search').addEventListener('input', (e) => render(e.target.value));
  render();
}
if ($('contact-form')) {
  $('contact-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const msg = $('message').value.trim();
    let error = '';
    if (!EMAIL.test($('c-email').value.trim())) error = 'Enter a valid email address';
    else if (msg.length < 20) error = 'Message must be at least 20 characters';
    else if (msg.length > 500) error = 'Message must be at most 500 characters';
    $('contact-error').textContent = error;
    $('contact-success').textContent = error ? '' : 'Thanks! We will reply within 2 working days.';
  });
}
