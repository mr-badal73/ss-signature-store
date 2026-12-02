(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const formatMoney = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(value || 0));
  const deliveryFee = subtotal => subtotal > 0 && subtotal < 1999 ? 99 : 0;
  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const productPhotos = product => [...new Set((Array.isArray(product.images) && product.images.length ? product.images : [product.image]).filter(image => typeof image === 'string' && image))].slice(0, 10);
  const readStoredArray = key => {
    try {
      const value = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(value) ? value : [];
    } catch {
      return [];
    }
  };
  const writeStoredArray = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Keep the current session usable if browser storage is unavailable. */ }
  };
  const store = {
    products: [],
    loaded: false,
    gender: 'All',
    category: 'All',
    query: '',
    sort: 'featured',
    limit: 8,
    activeProduct: null,
    activeSize: '',
    customer: null,
    cart: readStoredArray('ss-signature-bag').filter(line => line && typeof line === 'object' && !Array.isArray(line) && typeof line.productId === 'string' && typeof line.size === 'string'),
    likes: new Set(readStoredArray('ss-signature-likes').filter(id => typeof id === 'string')),
  };

  const toast = message => {
    const node = $('#toast');
    node.textContent = message;
    node.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => node.classList.remove('show'), 2500);
  };

  async function api(url, options = {}) {
    const response = await fetch(url, { credentials: 'same-origin', ...options, headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) } });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Something went wrong. Please try again.');
    return result;
  }

  async function refreshCustomerSession() {
    try {
      const { authenticated, customer } = await api('/api/customer/session');
      store.customer = authenticated ? customer : null;
      const label = $('#accountLabel');
      if (label) label.textContent = store.customer ? store.customer.name.split(/\s+/)[0] : 'Account';
    } catch { store.customer = null; }
  }

  document.querySelectorAll('[data-whatsapp]').forEach(link => {
    const wholesale = link.dataset.whatsapp === 'wholesale';
    const message = wholesale
      ? 'Hello S&S Signature, I am interested in wholesale and bulk buying. Please share your catalogue, minimum order quantity, wholesale prices, and terms.'
      : 'Hi S&S Signature, I have a question about a product or my customer order. Please help me.';
    link.href = `https://wa.me/919024224782?text=${encodeURIComponent(message)}`;
  });

  function saveCart() {
    writeStoredArray('ss-signature-bag', store.cart);
    renderCart();
  }

  function getVisibleProducts() {
    let results = store.products.filter(product => (store.gender === 'All' || product.gender === store.gender) && (store.category === 'All' || String(product.category || '').trim().toLowerCase() === store.category.toLowerCase()) && `${product.name} ${product.category} ${product.gender}`.toLowerCase().includes(store.query.toLowerCase()));
    if (store.sort === 'newest') results = [...results].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    if (store.sort === 'price-low') results = [...results].sort((a, b) => a.price - b.price);
    if (store.sort === 'price-high') results = [...results].sort((a, b) => b.price - a.price);
    if (store.sort === 'az') results = [...results].sort((a, b) => a.name.localeCompare(b.name));
    return results;
  }

  function renderCategoryFilters() {
    const eligible = store.products.filter(product => store.gender === 'All' || product.gender === store.gender);
    const categories = [...new Map(eligible.map(product => {
      const category = String(product.category || '').trim();
      return [category.toLowerCase(), category];
    }).filter(([key]) => key)).values()].sort((a, b) => a.localeCompare(b));
    if (store.category !== 'All' && !categories.some(category => category.toLowerCase() === store.category.toLowerCase())) store.category = 'All';
    const options = ['All', ...categories];
    $('#categoryFilters').innerHTML = options.map(category => {
      const label = category === 'All' ? 'All pieces' : category;
      const active = category.toLowerCase() === store.category.toLowerCase();
      return `<button class="category-chip ${active ? 'active' : ''}" data-category="${escapeHTML(category)}" aria-pressed="${active}">${escapeHTML(label)}</button>`;
    }).join('');
  }

  function renderProducts() {
    renderCategoryFilters();
    const all = getVisibleProducts();
    const shown = all.slice(0, store.limit);
    $('#productCount').textContent = all.length ? `A few good things, just for you · ${all.length} pieces` : 'Nothing here just yet';
    $('#productGrid').innerHTML = shown.map((product, index) => {
      const photos = productPhotos(product);
      const firstPhoto = photos[0] || product.image;
      const secondPhoto = photos[1];
      return `
        <article class="product-card" style="animation-delay:${Math.min(index * 45, 250)}ms">
          <div class="product-image-wrap" data-open-product="${escapeHTML(product.id)}" data-image-index="0" tabindex="0" role="button" aria-label="View ${escapeHTML(product.name)}">
            <img class="product-main-photo" src="${escapeHTML(firstPhoto)}" alt="${escapeHTML(product.name)}" loading="lazy" onerror="this.onerror=null;this.src='/public/fallback.svg'">
            ${secondPhoto ? `<img class="product-alt-photo" src="${escapeHTML(secondPhoto)}" alt="Alternate view of ${escapeHTML(product.name)}" loading="lazy" onerror="this.onerror=null;this.src='/public/fallback.svg'">` : ''}
            ${(product.demo || product.badge) ? `<span class="product-badge ${product.demo ? 'sample-badge' : ''}">${product.demo ? 'Sample · preview' : escapeHTML(product.badge)}</span>` : ''}
            <button class="product-heart ${store.likes.has(product.id) ? 'liked' : ''}" data-like="${escapeHTML(product.id)}" aria-label="${store.likes.has(product.id) ? 'Remove from' : 'Add to'} favourites"><svg><use href="#i-heart"/></svg></button>
            ${photos.length > 1 ? `<button class="product-photo-next" type="button" data-image-next="${escapeHTML(product.id)}" aria-label="Show next photo">↻ <span>1/${photos.length}</span></button>` : ''}
            <button class="quick-add" data-open-product="${escapeHTML(product.id)}">Choose your size <svg><use href="#i-arrow"/></svg></button>
          </div>
          <div class="product-info" data-open-product="${escapeHTML(product.id)}" tabindex="0" role="link" aria-label="View details for ${escapeHTML(product.name)}"><p class="product-category">${escapeHTML(product.gender)} · ${escapeHTML(product.category)}</p><h3 class="product-name">${escapeHTML(product.name)}</h3><div class="product-price">${formatMoney(product.price)}${product.compareAt > product.price ? ` <del>${formatMoney(product.compareAt)}</del>` : ''}</div></div>
        </article>`;
    }).join('');
    $('#productGrid').querySelectorAll('.product-card').forEach((card, index) => {
      if (!shown[index]?.demo) return;
      const price = card.querySelector('.product-price');
      if (price) price.textContent = 'Preview only · not for sale';
      const previewLink = card.querySelector('.quick-add');
      if (previewLink) previewLink.textContent = 'View preview';
    });
    $('#emptyProducts').classList.toggle('hidden', all.length !== 0);
    $('#productGrid').classList.toggle('hidden', all.length === 0);
    $('#morePieces').parentElement.classList.toggle('hidden', all.length <= store.limit);
    $$('#genderFilters .filter-chip').forEach(chip => chip.classList.toggle('active', chip.dataset.gender === store.gender));
  }

  function refreshProducts() {
    api('/api/products').then(data => {
      store.products = data.products || [];
      store.loaded = true;
      renderProducts();
      renderCart();
      if (new URLSearchParams(location.search).get('bag') === '1') {
        history.replaceState({}, '', '/#shop');
        renderCart();
        openPanel($('#bagPanel'));
      }
    }).catch(() => {
      $('#productGrid').innerHTML = '<p class="load-error">We are having a little trouble loading the collection. Please refresh in a moment.</p>';
    });
  }

  async function loadSiteImages() {
    try {
      const { images = {} } = await api('/api/site-images');
      Object.entries(images).forEach(([slot, url]) => {
        const image = document.querySelector(`[data-site-image="${slot}"]`);
        if (image && typeof url === 'string') image.src = url;
      });
    } catch { /* The built-in storefront photos remain as a fallback. */ }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') loadSiteImages();
  });

  function openPanel(panel) {
    $('#scrim').classList.add('open');
    panel.classList.add('open');
    panel.setAttribute('aria-hidden', 'false');
    document.body.classList.add('panel-open');
  }
  function closePanels() {
    $$('.side-panel').forEach(panel => { panel.classList.remove('open'); panel.setAttribute('aria-hidden', 'true'); });
    $('#scrim').classList.remove('open');
    document.body.classList.remove('panel-open');
  }

  function openModal(modal) {
    closePanels();
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
  }
  function closeModals() {
    $$('.modal-wrap').forEach(modal => { modal.classList.remove('open'); modal.setAttribute('aria-hidden', 'true'); });
    document.body.classList.remove('modal-open');
  }

  function showProduct(product) {
    location.href = `/product/${encodeURIComponent(product.id)}`;
  }

  function addToBag(product, size, quantity = 1) {
    if (product.demo) { toast('This sample piece is a preview and is not for sale.'); return; }
    const existing = store.cart.find(line => line.productId === product.id && line.size === size);
    if (existing && existing.quantity >= 10) { toast('You can order up to 10 of one size.'); return; }
    if (existing) existing.quantity = Math.min(10, existing.quantity + quantity);
    else store.cart.push({ productId: product.id, size, quantity: Math.min(10, quantity) });
    saveCart();
    closeModals();
    toast(`${product.name} · size ${size} is in your bag`);
    openPanel($('#bagPanel'));
  }

  function renderCart() {
    if (!store.loaded) return;
    const validLines = store.cart.filter(line => store.products.some(product => product.id === line.productId && (product.sizes || []).includes(line.size))).map(line => ({ ...line, quantity: Math.max(1, Math.min(10, Number(line.quantity) || 1)) }));
    if (JSON.stringify(validLines) !== JSON.stringify(store.cart)) { store.cart = validLines; writeStoredArray('ss-signature-bag', validLines); }
    const count = store.cart.reduce((sum, line) => sum + line.quantity, 0);
    const subtotal = store.cart.reduce((sum, line) => {
      const product = store.products.find(item => item.id === line.productId);
      return sum + (product ? Number(product.price) * line.quantity : 0);
    }, 0);
    $('#bagCount').textContent = count;
    $('#panelBagCount').textContent = `(${count})`;
    $('#bagSubtotal').textContent = formatMoney(subtotal);
    const remaining = Math.max(0, 1999 - subtotal);
    $('#shippingMessage').textContent = remaining ? `Add ${formatMoney(remaining)} for complimentary delivery.` : 'Lovely — complimentary delivery is on us.';
    $('#shippingFill').style.width = `${Math.min(100, (subtotal / 1999) * 100)}%`;
    $('#bagShipping').textContent = formatMoney(deliveryFee(subtotal));
    $('#bagTotal').textContent = formatMoney(subtotal + deliveryFee(subtotal));
    if (!store.cart.length) {
      $('#bagItems').innerHTML = '<div class="bag-empty"><svg><use href="#i-bag"/></svg><h3>Your bag is taking a little break.</h3><p>Let’s find something that feels like you.</p><button class="button button-dark" id="startShopping">Explore the collection</button></div>';
      $('#bagBottom').classList.add('hidden');
    } else {
      $('#bagBottom').classList.remove('hidden');
      $('#bagItems').innerHTML = store.cart.map((line, index) => {
        const product = store.products.find(item => item.id === line.productId);
        if (!product) return '';
        return `<article class="bag-line"><img src="${escapeHTML(product.image)}" alt="${escapeHTML(product.name)}" onerror="this.onerror=null;this.src='/public/fallback.svg'"><div class="bag-line-details"><h3>${escapeHTML(product.name)}</h3><p>Size ${escapeHTML(line.size)} · ${escapeHTML(product.gender)}</p><strong>${formatMoney(product.price)}</strong><div class="quantity-controls"><button data-quantity="${index}" data-delta="-1" aria-label="Remove one"><svg><use href="#i-minus"/></svg></button><span>${line.quantity}</span><button data-quantity="${index}" data-delta="1" aria-label="Add one" ${line.quantity >= 10 ? 'disabled' : ''}><svg><use href="#i-plus"/></svg></button></div></div><button class="remove-line" data-remove="${index}" aria-label="Remove ${escapeHTML(product.name)}"><svg><use href="#i-close"/></svg></button></article>`;
      }).join('');
    }
  }

  async function showCheckout() {
    if (!store.cart.length) return;
    if (!store.customer) await refreshCustomerSession();
    const summary = store.cart.map(line => {
      const product = store.products.find(item => item.id === line.productId);
      return product ? `<div class="checkout-summary-row"><span>${escapeHTML(product.name)} · ${escapeHTML(line.size)} × ${line.quantity}</span><span>${formatMoney(product.price * line.quantity)}</span></div>` : '';
    }).join('');
    const subtotal = store.cart.reduce((sum, line) => sum + Number(store.products.find(product => product.id === line.productId)?.price || 0) * line.quantity, 0);
    const fee = deliveryFee(subtotal);
    const total = subtotal + fee;
    $('#checkoutContent').innerHTML = `<p class="eyebrow">ALMOST YOURS</p><h2>Where should we send it?</h2><p class="checkout-intro">Add your delivery details below. Payment is collected in cash when your order arrives.</p><div class="checkout-summary">${summary}<div class="checkout-summary-row"><span>Subtotal</span><span>${formatMoney(subtotal)}</span></div><div class="checkout-summary-row"><span>Delivery</span><span>${fee ? formatMoney(fee) : 'Complimentary'}</span></div><div class="checkout-summary-row checkout-summary-total"><span>Total · Cash on Delivery</span><span>${formatMoney(total)}</span></div></div><form id="checkoutForm"><div class="checkout-grid"><label class="checkout-field"><span>FULL NAME *</span><input name="name" autocomplete="name" required minlength="2" maxlength="100" placeholder="Your name"></label><label class="checkout-field"><span>MOBILE NUMBER *</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" required minlength="10" maxlength="20" pattern="[0-9+(). -]{10,20}" placeholder="10-digit mobile number"></label><label class="checkout-field wide"><span>DELIVERY ADDRESS *</span><textarea name="address" autocomplete="street-address" required minlength="8" maxlength="300" placeholder="House / flat, street, area"></textarea></label><label class="checkout-field wide"><span>CITY *</span><input name="city" autocomplete="address-level2" required minlength="2" maxlength="80" placeholder="City"></label><label class="checkout-field wide"><span>ORDER NOTE <small>(OPTIONAL)</small></span><textarea name="note" maxlength="500" placeholder="Landmark or delivery instructions"></textarea></label><div class="checkout-honeypot" aria-hidden="true"><label>Leave this field empty<input name="website" tabindex="-1" autocomplete="off"></label></div></div><p class="checkout-error hidden" id="checkoutError" role="alert"></p><button class="button button-dark checkout-submit" type="submit">Place Cash on Delivery order <svg><use href="#i-arrow"/></svg></button><p class="checkout-intro">We’ll use your mobile number to contact you about this order.</p></form>`;
    if (store.customer) {
      const form = $('#checkoutForm');
      form.elements.name.value = store.customer.name || '';
      form.elements.phone.value = store.customer.phone || '';
      form.elements.city.value = store.customer.city || '';
    }
    closePanels();
    openModal($('#checkoutModal'));
  }

  document.addEventListener('click', event => {
    const wholesaleTrigger = event.target.closest('[data-open-wholesale]');
    if (wholesaleTrigger) {
      event.preventDefault();
      closePanels();
      openModal($('#wholesaleModal'));
      return;
    }
    const photoNext = event.target.closest('[data-image-next]');
    if (photoNext) {
      event.preventDefault();
      event.stopPropagation();
      const product = store.products.find(item => item.id === photoNext.dataset.imageNext);
      const photos = product ? productPhotos(product) : [];
      const frame = photoNext.closest('.product-image-wrap');
      if (photos.length > 1 && frame) {
        const index = (Number(frame.dataset.imageIndex || 0) + 1) % photos.length;
        frame.dataset.imageIndex = String(index);
        frame.dataset.photoTouched = 'true';
        frame.querySelector('.product-main-photo').src = photos[index];
        const alternate = frame.querySelector('.product-alt-photo');
        if (alternate) alternate.src = photos[(index + 1) % photos.length];
        photoNext.querySelector('span').textContent = `${index + 1}/${photos.length}`;
      }
      return;
    }
    const genderLink = event.target.closest('[data-gender]');
    if (genderLink && genderLink.matches('a')) {
      store.gender = genderLink.dataset.gender;
      store.category = 'All';
      store.limit = 8;
      renderProducts();
      closePanels();
    }
    if (event.target.closest('#mobileMenu nav a')) closePanels();
    const productTrigger = event.target.closest('[data-open-product]');
    if (productTrigger && !event.target.closest('[data-like]')) {
      event.preventDefault();
      const product = store.products.find(item => item.id === productTrigger.dataset.openProduct);
      if (product) showProduct(product);
      return;
    }
    const sizeButton = event.target.closest('[data-size]');
    if (sizeButton) {
      store.activeSize = sizeButton.dataset.size;
      $$('.size-option').forEach(button => button.classList.toggle('selected', button === sizeButton));
      return;
    }
    const likeButton = event.target.closest('[data-like]');
    if (likeButton) {
      event.stopPropagation();
      const id = likeButton.dataset.like;
      if (store.likes.has(id)) store.likes.delete(id); else store.likes.add(id);
      writeStoredArray('ss-signature-likes', [...store.likes]);
      renderProducts();
      toast(store.likes.has(id) ? 'Saved to your favourites' : 'Removed from your favourites');
      return;
    }
    const quantityButton = event.target.closest('[data-quantity]');
    if (quantityButton) {
      const index = Number(quantityButton.dataset.quantity);
      if (store.cart[index]) store.cart[index].quantity = Math.max(1, Math.min(10, store.cart[index].quantity + Number(quantityButton.dataset.delta)));
      saveCart();
      return;
    }
    const removeButton = event.target.closest('[data-remove]');
    if (removeButton) {
      store.cart.splice(Number(removeButton.dataset.remove), 1);
      saveCart();
      return;
    }
    if (event.target.closest('#addToBag')) {
      if (!store.activeSize) { toast('Choose your size first'); return; }
      addToBag(store.activeProduct, store.activeSize);
      return;
    }
    if (event.target.closest('#startShopping')) { closePanels(); $('#shop').scrollIntoView({ behavior: 'smooth' }); return; }
    if (event.target.closest('#bagTrigger')) { renderCart(); openPanel($('#bagPanel')); return; }
    if (event.target.closest('#menuTrigger')) { openPanel($('#mobileMenu')); return; }
    if (event.target.closest('.panel-close') || event.target === $('#scrim')) { closePanels(); return; }
    if (event.target.closest('.modal-close') || event.target.classList.contains('modal-wrap')) { closeModals(); return; }
    if (event.target.closest('#searchTrigger')) { $('#productSearch').focus(); $('#shop').scrollIntoView({ behavior: 'smooth' }); return; }
    if (event.target.closest('#clearFilters')) { store.gender = 'All'; store.category = 'All'; store.query = ''; store.limit = 8; $('#productSearch').value = ''; renderProducts(); return; }
    if (event.target.closest('#morePieces')) { store.limit += 8; renderProducts(); return; }
    if (event.target.closest('#viewAllLink')) { store.gender = 'All'; store.category = 'All'; store.query = ''; $('#productSearch').value = ''; renderProducts(); return; }
    if (event.target.closest('#sizeGuide')) { toast('If you are between sizes, choose the larger one.'); return; }
  });

  $('#genderFilters').addEventListener('click', event => {
    const button = event.target.closest('[data-gender]');
    if (!button) return;
    store.gender = button.dataset.gender;
    store.category = 'All';
    store.limit = 8;
    renderProducts();
  });
  $('#categoryFilters').addEventListener('click', event => {
    const button = event.target.closest('[data-category]');
    if (!button) return;
    store.category = button.dataset.category;
    store.limit = 8;
    renderProducts();
  });
  $('#productSearch').addEventListener('input', event => { store.query = event.target.value.trim(); store.limit = 8; renderProducts(); });
  $('#productSort').addEventListener('change', event => { store.sort = event.target.value; renderProducts(); });
  $('#checkoutTrigger').addEventListener('click', showCheckout);
  document.addEventListener('submit', async event => {
    if (event.target.id !== 'checkoutForm') return;
    event.preventDefault();
    const form = event.target;
    const button = form.querySelector('[type="submit"]');
    const error = $('#checkoutError');
    error.classList.add('hidden');
    if (!form.reportValidity()) return;
    const values = new FormData(form);
    button.disabled = true;
    button.textContent = 'Placing your order…';
    try {
      const result = await api('/api/orders', { method: 'POST', body: JSON.stringify({ items: store.cart, customer: { name: values.get('name'), phone: values.get('phone'), address: values.get('address'), city: values.get('city'), note: values.get('note') }, website: values.get('website') }) });
      const orderMessage = encodeURIComponent(`Hi S&S Signature, I placed order ${result.orderId}. Please confirm it. Total: ${formatMoney(result.total)} (Cash on Delivery).`);
      store.cart = [];
      writeStoredArray('ss-signature-bag', []);
      renderCart();
      $('#checkoutContent').innerHTML = `<div class="order-success"><span class="success-mark">✓</span><p class="eyebrow">ORDER RECEIVED</p><h2>Thank you.</h2><p>Your Cash on Delivery order is saved. Keep this order number and contact us if you need help.</p><div class="order-number">${escapeHTML(result.orderId)}</div><p>Total: <strong>${formatMoney(result.total)}</strong> · Pay in cash when delivered.</p><a class="button button-dark" href="https://wa.me/919024224782?text=${orderMessage}" target="_blank" rel="noopener">Message us on WhatsApp ↗</a><button class="button button-outline" type="button" id="continueShopping">Continue shopping</button></div>`;
    } catch (problem) {
      error.textContent = problem.message;
      error.classList.remove('hidden');
      button.disabled = false;
      button.innerHTML = 'Place Cash on Delivery order <svg><use href="#i-arrow"/></svg>';
    }
  });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') { closePanels(); closeModals(); } });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || !event.target.matches('.product-image-wrap[data-open-product], .product-info[data-open-product]')) return;
    const product = store.products.find(item => item.id === event.target.dataset.openProduct);
    if (product) showProduct(product);
  });
  window.addEventListener('scroll', () => $('.site-header').classList.toggle('scrolled', window.scrollY > 20), { passive: true });

  const observer = new IntersectionObserver(entries => entries.forEach(entry => {
    if (entry.isIntersecting) { entry.target.classList.add('visible'); observer.unobserve(entry.target); }
  }), { threshold: .12 });
  $$('.reveal').forEach(node => observer.observe(node));
  api('/api/products').then(data => {
    store.products = data.products || [];
    store.loaded = true;
    renderProducts(); renderCart();
    if (new URLSearchParams(location.search).get('bag') === '1') { history.replaceState({}, '', '/#shop'); openPanel($('#bagPanel')); }
  }).catch(() => { $('#productGrid').innerHTML = '<p class="load-error">We are having a little trouble loading the collection. Please refresh in a moment.</p>'; });
  loadSiteImages();
  refreshCustomerSession();
  document.addEventListener('click', event => {
    if (event.target.closest('#continueShopping')) { closeModals(); $('#shop').scrollIntoView({ behavior: 'smooth' }); }
  });
})();
