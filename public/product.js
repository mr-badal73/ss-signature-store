(() => {
  const $ = selector => document.querySelector(selector);
  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const money = amount => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(amount || 0));
  const productId = decodeURIComponent(location.pathname.split('/').filter(Boolean).pop() || '');
  let product = null;
  function readBag() {
    try {
      const value = JSON.parse(localStorage.getItem('ss-signature-bag') || '[]');
      return Array.isArray(value) ? value.filter(line => line && typeof line === 'object' && !Array.isArray(line) && typeof line.productId === 'string' && typeof line.size === 'string') : [];
    } catch {
      return [];
    }
  }
  document.querySelectorAll('[data-whatsapp="customer"]').forEach(link => {
    const message = 'Hi S&S Signature, I have a question about a product or my customer order. Please help me.';
    link.href = `https://wa.me/919024224782?text=${encodeURIComponent(message)}`;
  });

  function photosForPiece(piece) {
    return [...new Set((Array.isArray(piece.images) && piece.images.length ? piece.images : [piece.image]).filter(image => typeof image === 'string' && image))].slice(0, 10);
  }

  function render() {
    const sizes = product.sizes || [];
    const photos = photosForPiece(product);
    document.title = `${product.name} — S&S Signature`;
    $('#productLayout').innerHTML = `
      <div class="product-gallery ${photos.length < 2 ? 'single-photo' : ''}">
        ${photos.length > 1 ? `<div class="product-thumbnails" aria-label="Choose a product photo">${photos.map((photo, index) => `<button class="product-gallery-thumb ${index === 0 ? 'active' : ''}" type="button" data-gallery-image="${index}" aria-label="Show product photo ${index + 1}" aria-pressed="${index === 0}"><img src="${escapeHTML(photo)}" alt=""></button>`).join('')}</div>` : ''}
        <div class="product-photo"><img id="detailMainPhoto" src="${escapeHTML(photos[0] || product.image)}" alt="${escapeHTML(product.name)}" onerror="this.onerror=null;this.src='/public/fallback.svg'"><span class="photo-caption">${escapeHTML(product.gender)} · ${escapeHTML(product.category)}${photos.length > 1 ? ` · ${photos.length} PHOTOS` : ''}</span></div>
      </div>
      <div class="product-copy"><p class="detail-eyebrow">${escapeHTML(product.gender)} · ${escapeHTML(product.category)}</p><h1>${escapeHTML(product.name)}</h1>
        <div class="detail-price">${money(product.price)}${Number(product.compareAt) > Number(product.price) ? ` <del>${money(product.compareAt)}</del>` : ''}</div>
        <p class="detail-description">${escapeHTML(product.description || 'A considered wardrobe piece, made for your everyday.')}</p>
        ${product.badge ? `<span class="detail-badge">${escapeHTML(product.badge)}</span>` : ''}
        <fieldset class="size-picker"><legend>CHOOSE YOUR SIZE <span id="sizeMessage"></span></legend><div class="detail-sizes">${sizes.map(size => `<label><input type="radio" name="size" value="${escapeHTML(size)}"><span>${escapeHTML(size)}</span></label>`).join('')}</div></fieldset>
        <button class="add-detail-button" id="addToBag">Add to your bag <span>↗</span></button>
        <p class="detail-policy">Cash on Delivery is available. Delivery is ₹99 below ₹1,999 and complimentary above ₹1,999.</p>
        <div class="detail-promises"><span>Cash on Delivery</span><span>Phone support</span><span>Jaipur-based studio</span></div>
      </div>`;
    if (product.demo) {
      const copy = $('#productLayout .product-copy');
      const price = copy.querySelector('.detail-price');
      price.textContent = 'Preview only · not for sale';
      copy.querySelector('.size-picker')?.remove();
      copy.querySelector('.detail-policy')?.remove();
      copy.querySelector('.detail-promises')?.remove();
      const note = document.createElement('p');
      note.className = 'detail-policy';
      note.textContent = 'Sample preview only. Product details, stock, and pricing have not been confirmed.';
      price.after(note);
      const button = copy.querySelector('#addToBag');
      button.disabled = true;
      button.textContent = 'Preview only · not for sale';
      button.style.opacity = '.62';
      button.style.cursor = 'not-allowed';
    }
    $('#productLoading').classList.add('hidden');
    $('#productLayout').classList.remove('hidden');
  }

  async function loadProduct() {
    try {
      const response = await fetch('/api/products', { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error('We could not load this piece.');
      product = (result.products || []).find(item => item.id === productId);
      if (!product) throw new Error('This piece could not be found. It may have been removed from the collection.');
      render();
    } catch (error) {
      $('#productLoading').classList.add('hidden');
      $('#productError').textContent = error.message || 'We could not load this piece. Please try again.';
      $('#productError').classList.remove('hidden');
    }
  }

  $('#productLayout').addEventListener('click', event => {
    const thumbnail = event.target.closest('[data-gallery-image]');
    if (thumbnail) {
      const index = Number(thumbnail.dataset.galleryImage);
      const photo = photosForPiece(product)[index];
      if (photo) $('#detailMainPhoto').src = photo;
      document.querySelectorAll('[data-gallery-image]').forEach(button => {
        const active = button === thumbnail;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
      });
      return;
    }
    if (!event.target.closest('#addToBag')) return;
    if (product.demo) return;
    const selected = document.querySelector('input[name="size"]:checked');
    if (!selected) { $('#sizeMessage').textContent = ' · Please choose one'; return; }
    const cart = readBag();
    const existing = cart.find(line => line.productId === product.id && line.size === selected.value);
    if (existing) existing.quantity = Math.min(10, Math.max(1, Number(existing.quantity) || 1) + 1);
    else cart.push({ productId: product.id, size: selected.value, quantity: 1 });
    try {
      localStorage.setItem('ss-signature-bag', JSON.stringify(cart));
    } catch {
      $('#sizeMessage').textContent = ' · Enable browser storage to save your bag';
      return;
    }
    location.href = '/?bag=1#shop';
  });
  $('#productLayout').addEventListener('change', event => {
    if (event.target.name === 'size') $('#sizeMessage').textContent = '';
  });
  loadProduct();
})();
