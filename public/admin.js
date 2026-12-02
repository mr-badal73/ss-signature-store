(() => {
  const $ = selector => document.querySelector(selector);
  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const money = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(value || 0));
  let selectedFiles = [];
  let photoPreviewUrls = [];
  let busy = false;
  let orderGender = 'All';
  const pendingSitePhotos = new WeakMap();

  const toast = message => {
    const node = $('#toast');
    node.textContent = message;
    node.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => node.classList.remove('show'), 2400);
  };

  async function api(url, options = {}) {
    const response = await fetch(url, { credentials: 'same-origin', ...options, headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) } });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Something went wrong. Please try again.');
    return result;
  }

  function dateLabel(date) {
    const parsed = new Date(date);
    if (Number.isNaN(parsed.getTime())) return 'Just now';
    return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(parsed);
  }

  function showDashboard(authenticated) {
    $('#loginView').classList.toggle('hidden', authenticated);
    $('#dashboard').classList.toggle('hidden', !authenticated);
    $('#logoutButton').classList.toggle('hidden', !authenticated);
    if (authenticated) refreshDashboard();
  }

  async function loadProducts() {
    const { products = [] } = await api('/api/products');
    $('#statProducts').textContent = products.length;
    $('#inventoryCount').textContent = `${products.length} ${products.length === 1 ? 'piece' : 'pieces'}`;
    if (!products.length) {
      $('#inventoryList').innerHTML = '<div class="empty-state">Your collection is empty. Add your first piece above.</div>';
      return;
    }
    $('#inventoryList').innerHTML = products.map(product => `<article class="inventory-row"><img src="${escapeHTML(product.image)}" alt="" onerror="this.onerror=null;this.src='/public/fallback.svg'"><div class="inventory-name">${escapeHTML(product.name)}<small>${escapeHTML(product.gender)} · ${escapeHTML(product.category)}</small></div><span class="inventory-price">${money(product.price)}</span><span class="inventory-sizes">${(product.sizes || []).map(escapeHTML).join(' · ')}</span><button class="delete-button" data-delete="${escapeHTML(product.id)}">Remove</button></article>`).join('');
    $('#inventoryList').querySelectorAll('.inventory-row').forEach((row, index) => {
      if (!products[index]?.demo) return;
      const details = row.querySelector('.inventory-name small');
      if (details) { details.textContent = 'SAMPLE PREVIEW · NOT FOR SALE'; details.classList.add('demo-pill'); }
      const price = row.querySelector('.inventory-price');
      if (price) price.textContent = 'Preview';
    });
  }

  async function loadOrders() {
    const { orders = [] } = await api('/api/orders');
    $('#statOrders').textContent = orders.filter(order => order.status === 'New').length;
    const visible = orders.filter(order => orderGender === 'All' || (order.items || []).some(item => item.gender === orderGender));
    if (!visible.length) {
      $('#ordersList').innerHTML = `<div class="empty-state">${orders.length ? 'No orders in this collection.' : 'Your first order will appear here.'}</div>`;
      return;
    }
    const statuses = ['New', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
    $('#ordersList').innerHTML = visible.map(order => {
      const customer = order.customer || {};
      const phone = String(customer.phone || '');
      const tel = phone.replace(/[^\d+]/g, '');
      const waPhone = phone.replace(/\D/g, '');
      const waNumber = waPhone.length === 10 ? `91${waPhone}` : waPhone;
      const message = encodeURIComponent(`Hi ${customer.name || 'there'}, this is S&S Signature about order ${order.id}.`);
      const items = (order.items || []).map(item => {
        const details = [item.name, item.gender, `Size ${item.size} × ${Number(item.quantity) || 1}`].filter(Boolean).map(escapeHTML).join(' · ');
        return `<div class="order-item-row"><span>${details}</span><b>${money((Number(item.price) || 0) * (Number(item.quantity) || 1))}</b></div>`;
      }).join('');
      const address = [customer.address, customer.city].filter(Boolean).map(escapeHTML).join(', ');
      return `<article class="order-entry"><div class="order-head"><span class="order-id">${escapeHTML(order.id)}</span><span class="order-date">${escapeHTML(dateLabel(order.createdAt))}</span></div><div class="order-badges"><span class="gender-badge">${escapeHTML(order.payment || 'Cash on Delivery')}</span></div><h3 class="order-name">${escapeHTML(customer.name || 'Customer')}</h3><div class="order-detail">${escapeHTML(address)}${customer.note ? `<br>Note: ${escapeHTML(customer.note)}` : ''}</div><div class="customer-contact">${phone ? `<a href="tel:${escapeHTML(tel)}">Call ${escapeHTML(phone)}</a><a href="https://wa.me/${escapeHTML(waNumber)}?text=${message}" target="_blank" rel="noopener">WhatsApp customer ↗</a>` : '<span>Customer mobile number unavailable</span>'}</div><div class="order-line-items">${items}</div><div class="order-bottom"><span class="order-total">${money(order.total)}</span><select class="order-status" data-order-status="${escapeHTML(order.id)}" aria-label="Order status">${statuses.map(status => `<option value="${status}" ${order.status === status ? 'selected' : ''}>${status}</option>`).join('')}</select></div></article>`;
    }).join('');
  }

  async function loadSiteImages() {
    const { images = {} } = await api('/api/site-images');
    Object.entries(images).forEach(([slot, url]) => {
      const preview = document.querySelector(`[data-site-image-preview="${slot}"]`);
      if (preview && typeof url === 'string') preview.src = url;
    });
  }

  async function refreshDashboard() {
    try { await Promise.all([loadProducts(), loadOrders(), loadSiteImages()]); }
    catch (error) { toast(error.message); }
  }

  function fileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function clearPhotoPreviews() {
    photoPreviewUrls.forEach(url => URL.revokeObjectURL(url));
    photoPreviewUrls = [];
    $('#photoPreviews').replaceChildren();
  }

  function readPhotos(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const clearSelection = () => {
      selectedFiles = [];
      $('#productPhoto').value = '';
      $('#photoName').textContent = 'Choose product photos';
      $('#photoDrop').classList.remove('has-photo');
      clearPhotoPreviews();
    };
    if (files.length > 10) { toast('Choose up to 10 photos for one piece.'); clearSelection(); return; }
    const valid = ['image/jpeg', 'image/png', 'image/webp'];
    if (files.some(file => !valid.includes(file.type))) { toast('Please choose JPG, PNG, or WEBP photos only.'); clearSelection(); return; }
    if (files.some(file => file.size > 8 * 1024 * 1024)) { toast('Each product photo must be smaller than 8 MB.'); clearSelection(); return; }
    selectedFiles = files;
    clearPhotoPreviews();
    files.forEach((file, index) => {
      const url = URL.createObjectURL(file);
      photoPreviewUrls.push(url);
      const card = document.createElement('div');
      card.className = 'product-photo-preview';
      const image = document.createElement('img');
      image.src = url;
      image.alt = `Product photo ${index + 1}: ${file.name}`;
      const number = document.createElement('span');
      number.textContent = String(index + 1).padStart(2, '0');
      card.append(image, number);
      $('#photoPreviews').append(card);
    });
    $('#photoName').textContent = `${files.length} photo${files.length === 1 ? '' : 's'} selected`;
    $('#photoDrop').classList.add('has-photo');
  }

  $('#loginForm').addEventListener('submit', async event => {
    event.preventDefault();
    const error = $('#loginError');
    error.classList.add('hidden');
    try {
      await api('/api/login', { method: 'POST', body: JSON.stringify({ password: $('#adminPassword').value }) });
      showDashboard(true);
      $('#adminPassword').value = '';
    } catch (problem) { error.textContent = problem.message; error.classList.remove('hidden'); }
  });

  $('#logoutButton').addEventListener('click', async () => {
    try { await api('/api/logout', { method: 'POST', body: '{}' }); }
    finally { showDashboard(false); $('#adminPassword').value = ''; }
  });

  $('#productPhoto').addEventListener('change', event => readPhotos(event.target.files));
  $('#photoDrop').addEventListener('dragover', event => { event.preventDefault(); $('#photoDrop').classList.add('dragging'); });
  $('#photoDrop').addEventListener('dragleave', () => $('#photoDrop').classList.remove('dragging'));
  $('#photoDrop').addEventListener('drop', event => {
    event.preventDefault();
    $('#photoDrop').classList.remove('dragging');
    const transfer = new DataTransfer();
    [...event.dataTransfer.files].slice(0, 11).forEach(file => transfer.items.add(file));
    $('#productPhoto').files = transfer.files;
    readPhotos(transfer.files);
  });

  $('#productForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    const form = event.target;
    const error = $('#productError');
    const button = form.querySelector('[type="submit"]');
    error.classList.add('hidden');
    if (!selectedFiles.length) { error.textContent = 'Choose at least one product photo to continue.'; error.classList.remove('hidden'); return; }
    const data = new FormData(form);
    const sizes = [...form.querySelectorAll('input[name="sizes"]:checked')].map(input => input.value);
    if (!sizes.length) { error.textContent = 'Choose at least one available size.'; error.classList.remove('hidden'); return; }
    busy = true;
    button.disabled = true;
    button.textContent = 'Preparing your piece…';
    try {
      const images = [];
      for (let index = 0; index < selectedFiles.length; index++) {
        button.textContent = `Uploading photos ${index + 1}/${selectedFiles.length}…`;
        const imageData = await fileAsDataUrl(selectedFiles[index]);
        const uploaded = await api('/api/product-images', { method: 'POST', body: JSON.stringify({ imageData }) });
        images.push(uploaded.image);
      }
      button.textContent = 'Adding your piece…';
      await api('/api/products', { method: 'POST', body: JSON.stringify({ name: data.get('name'), category: data.get('category'), gender: data.get('gender'), price: data.get('price'), compareAt: data.get('compareAt'), badge: data.get('badge'), description: data.get('description'), sizes, images }) });
      form.reset();
      selectedFiles = [];
      $('#photoName').textContent = 'Choose product photos';
      clearPhotoPreviews();
      $('#photoDrop').classList.remove('has-photo');
      toast('Your new piece is now live in the shop.');
      await loadProducts();
    } catch (problem) { error.textContent = problem.message; error.classList.remove('hidden'); }
    finally { busy = false; button.disabled = false; button.innerHTML = 'Add to my collection <span>↗</span>'; }
  });

  $('#inventoryList').addEventListener('click', async event => {
    const button = event.target.closest('[data-delete]');
    if (!button) return;
    const row = button.closest('.inventory-row');
    const name = row?.querySelector('.inventory-name')?.childNodes[0]?.textContent?.trim() || 'this piece';
    if (!window.confirm(`Remove ${name} from your shop?`)) return;
    button.disabled = true;
    try { await api(`/api/products/${encodeURIComponent(button.dataset.delete)}`, { method: 'DELETE' }); toast('Piece removed from your collection.'); await loadProducts(); }
    catch (error) { toast(error.message); button.disabled = false; }
  });

  $('#ordersList').addEventListener('change', async event => {
    const select = event.target.closest('[data-order-status]');
    if (!select) return;
    select.disabled = true;
    try {
      await api(`/api/orders/${encodeURIComponent(select.dataset.orderStatus)}`, { method: 'PATCH', body: JSON.stringify({ status: select.value }) });
      toast('Order status updated.');
      await loadOrders();
    } catch (error) { toast(error.message); await loadOrders(); }
    finally { select.disabled = false; }
  });

  $('#orderGenderFilters')?.addEventListener('click', event => {
    const button = event.target.closest('[data-order-gender]');
    if (!button) return;
    orderGender = button.dataset.orderGender;
    document.querySelectorAll('[data-order-gender]').forEach(item => item.classList.toggle('active', item === button));
    loadOrders().catch(error => toast(error.message));
  });
  $('#productForm').elements.gender.addEventListener('change', event => {
    const defaults = event.target.value === 'Men' ? ['M', 'L', 'XL', 'XXL'] : ['S', 'M', 'L', 'XL'];
    document.querySelectorAll('input[name="sizes"]').forEach(input => { input.checked = defaults.includes(input.value); });
  });
  $('#refreshOrders').addEventListener('click', refreshDashboard);

  $('#dashboard').addEventListener('change', async event => {
    const input = event.target.closest('.site-image-form input[type="file"]');
    if (!input) return;
    const form = input.closest('[data-site-image-form]');
    const file = input.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { toast('Please choose a JPG, PNG, or WEBP photo.'); input.value = ''; return; }
    if (file.size > 8 * 1024 * 1024) { toast('Storefront photos need to be smaller than 8 MB.'); input.value = ''; return; }
    try {
      const data = await fileAsDataUrl(file);
      pendingSitePhotos.set(form, data);
      form.querySelector('[data-site-image-preview]').src = data;
      form.querySelector('.site-image-picker').firstChild.nodeValue = file.name;
    } catch { toast('That photo could not be read. Please try another one.'); input.value = ''; }
  });

  $('#dashboard').addEventListener('submit', async event => {
    const form = event.target.closest('[data-site-image-form]');
    if (!form) return;
    event.preventDefault();
    const file = form.elements.image.files?.[0];
    if (!file) { toast('Choose a photo before saving.'); return; }
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    button.textContent = 'Saving…';
    try {
      const imageData = pendingSitePhotos.get(form) || await fileAsDataUrl(file);
      const { images = {} } = await api('/api/site-images', { method: 'POST', body: JSON.stringify({ slot: form.dataset.slot, imageData }) });
      const preview = form.querySelector('[data-site-image-preview]');
      preview.src = images[form.dataset.slot];
      pendingSitePhotos.delete(form);
      form.reset();
      form.querySelector('.site-image-picker').firstChild.nodeValue = 'Choose a photo';
      toast('Photo saved. The storefront will show it when refreshed.');
    } catch (problem) { toast(problem.message); }
    finally { button.disabled = false; button.innerHTML = 'Save photo <span>↗</span>'; }
  });

  api('/api/admin/session').then(({ authenticated }) => showDashboard(authenticated)).catch(() => showDashboard(false));
})();
