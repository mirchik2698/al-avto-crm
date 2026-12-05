const state={view:'tires',user:null,tab:'orders',selected:null,importRows:[],branches:[]};
const money=v=>new Intl.NumberFormat('ru-RU').format(Number(v||0));
const esc=v=>String(v??'').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
async function api(path,options={}){
  if (window.alautoPreview) {
    if (path.startsWith('/catalog/')) return window.alautoPreview.catalog(path);
    return window.alautoPreview.workspace(path, options);
  }
  const headers=options.body instanceof FormData?{}:{'Content-Type':'application/json'};
  if(state.user?.token)headers.Authorization=`Bearer ${state.user.token}`;
  const r=await fetch(`/api${path}`,{...options,headers:{...headers,...options.headers}});
  if(r.status===204)return null;const data=await r.json().catch(()=>({}));
  if (!r.ok) {
    const detail = Array.isArray(data.detail) ? data.detail.map(issue => issue.msg.replace(/^Value error, /, '')).join('. ') : data.detail;
    throw Error(detail || 'Не удалось выполнить запрос.');
  }
  return data;
}
async function apiBlob(path){
  const headers={};
  if(state.user?.token)headers.Authorization=`Bearer ${state.user.token}`;
  const response=await fetch(`/api${path}`,{headers});
  if(!response.ok){
    const data=await response.json().catch(()=>({}));
    throw Error(data.detail || 'Не удалось загрузить фотографию.');
  }
  return response.blob();
}
function message(text,type='error'){const el=document.getElementById('appMessage');el.textContent=text;el.className=`app-message ${type}`;setTimeout(()=>el.className='app-message',5000)}
const schemas={
 tires:{title:'Шины',kicker:'Каталог шин',primary:[['Ширина','width',['—', ...Array.from({length:20}, (_, index) => String(155 + index * 10))]],['Профиль','profile',['—','25','30','35','40','45','50','55','60','65','70','75','80']],['Диаметр','diameter',['—','14','15','16','17','18','19','20','21','22']],['Сезон','season',['—','Лето','Зима']]],secondary:[]},
 wheels:{title:'Диски',kicker:'Каталог дисков',primary:[['Диаметр','diameter',['—','15','16','17','18','19']],['Разболтовка','bolt_pattern',['—','4×100','5×108','5×112','5×114.3','5×120']]],secondary:['wheel_width','center_bore_min','et']}
};
const showProducts = document.getElementById('showProducts');
const tirePreferences = document.getElementById('tirePreferences');
const tirePriceOrder = document.getElementById('tirePriceOrder');
const tirePairCard = document.getElementById('tirePairCard');
const includeTirePair = document.getElementById('includeTirePair');
const tirePairSize = document.getElementById('tirePairSize');
const tirePairs = new Map([
  ['225/35/20', ['255/30', '265/30']],
  ['235/30/20', ['265/25', '275/25', '285/25']],
  ['235/35/20', ['265/30', '275/30']],
  ['235/45/20', ['255/40', '265/40']],
  ['245/30/20', ['285/25', '295/25']],
  ['245/35/20', ['275/30', '285/30', '295/30']],
  ['245/40/20', ['275/35', '285/35']],
  ['245/45/20', ['275/40']],
  ['255/30/20', ['295/25', '305/25']],
  ['255/35/20', ['285/30', '295/30']],
  ['255/40/20', ['285/35', '295/35']],
  ['255/45/20', ['285/40']],
  ['265/30/20', ['305/25', '325/25']],
  ['265/35/20', ['295/30', '305/30']],
  ['265/40/20', ['295/35', '305/35']],
  ['265/45/20', ['295/40']],
  ['265/50/20', ['295/45']],
  ['275/35/20', ['305/30']],
  ['275/40/20', ['315/35']],
  ['275/45/20', ['305/40']],
  ['275/50/20', ['305/45']],
  ['295/35/20', ['335/30', '345/30']]
]);
let pairKey = '';

function tireSizeKey(params) {
  return ['width', 'profile', 'diameter'].map(name => params.get(name)).join('/');
}

function staggeredRearSizes(params) {
  if (!['18', '19', '20'].includes(params.get('diameter'))) return [];
  const front = params.get('width') + '/' + params.get('profile');
  const shared = tirePairs.get(front + '/20') || [];
  return tireSizeKey(params) === '245/45/18' ? ['265/40', ...shared] : shared;
}
tirePreferences.addEventListener('change', loadCatalog);
includeTirePair.addEventListener('change', loadCatalog);
function control([label, name, items]) {
  const options = items.map((value, index) =>
    `<option value="${index ? esc(value) : ''}">${esc(['bolt_pattern', 'center_bore_min'].includes(name) ? value.replaceAll('.', ',') : value)}</option>`).join('');
  return `<div class="filter-control">
    <label for="filter-${name}">${label}</label>
    <select id="filter-${name}" name="${name}">${options}</select>
  </div>`;
}

function sizeGridControl([label, name, items], required = true) {
  const choices = (required ? items.slice(1) : items).map((value, index) => `
    <label class="tire-season-choice">
      <input type="radio" name="${esc(name)}" value="${!required && index === 0 ? '' : esc(value)}"${required ? ' required' : ''}>
      <span>${esc(value.replaceAll('.', ','))}</span>
    </label>`).join('');
  return `<div class="filter-control tire-size-control tire-size-${name}">
    <span class="tire-size-label" id="tire-${name}-label">${esc(label)}${name === 'width' ? ', мм' : ''}</span>
    <details class="tire-size-picker" data-empty="${esc(items[0])}">
      <summary aria-labelledby="tire-${name}-label tire-${name}-value"><span id="tire-${name}-value">${esc(items[0])}</span></summary>
      <div class="tire-size-options" role="group" aria-labelledby="tire-${name}-label">${choices}</div>
    </details>
  </div>`;
}

function tireSeasonControl([label, name, items]) {
  const choices = items.slice(1).map(value => `
    <label class="tire-season-choice">
      <input type="radio" name="${esc(name)}" value="${esc(value)}" required>
      <span>${esc(value)}</span>
    </label>`).join('');
  return `<div class="tire-options">
    <fieldset class="tire-season">
      <legend>${esc(label)}</legend>
      <div class="tire-season-options">${choices}</div>
    </fieldset>
    <div class="tire-season-options tire-extra-options">
      <label class="tire-season-choice"><input type="checkbox" name="studded" value="Да"><span>Шип</span></label>
      <label class="tire-season-choice"><input type="checkbox" name="commercial" value="Да"><span>Коммерческие</span></label>
    </div>
  </div>`;
}

function updateFilterButton() {
  const minimumWidth = Number(filterForm.querySelector('[name=width_from]:checked')?.value);
  for (const option of filterForm.querySelectorAll('[name=width_to]')) {
    const belowMinimum = Boolean(option.value) && Number(option.value) < minimumWidth;
    option.closest('label').hidden = belowMinimum;
    option.disabled = belowMinimum;
    if (belowMinimum && option.checked) option.checked = false;
  }
  for (const picker of filterForm.querySelectorAll('.tire-size-picker')) {
    picker.querySelector('summary span').textContent = picker.querySelector('input:checked')?.value.replaceAll('.', ',') || picker.dataset.empty;
  }
  const params = query();
  const nextPairKey = state.view === 'tires' ? tireSizeKey(params) : '';
  const rearSizes = state.view === 'tires' ? staggeredRearSizes(params) : [];
  if (nextPairKey !== pairKey) includeTirePair.checked = false;
  pairKey = nextPairKey;
  tirePairCard.hidden = !rearSizes.length;
  tirePairSize.textContent = rearSizes.map(size => size + ' R' + params.get('diameter')).join(', ');
  showProducts.disabled = [...primaryFilters.querySelectorAll('[required]')].some(input => input.validity.valueMissing);
}

function renderFilters() {
  const schema = schemas[state.view];
  const tires = state.view === 'tires';
  catalogTitle.textContent = schema.title;
  tirePreferences.hidden = !tires;
  tirePreferences.querySelector('[name=min_stock]').disabled = !tires;
  filterForm.classList.toggle('tire-filters', tires);
  primaryFilters.classList.toggle('wheels', !tires);
  primaryFilters.innerHTML = schema.primary.map(field => {
    if (tires && field[1] !== 'season') return sizeGridControl(field);
    if (tires && field[1] === 'season') return tireSeasonControl(field);
    return control(field);
  }).join('');
  if (tires) {
    primaryFilters.prepend(primaryFilters.querySelector('.tire-season'));
    primaryFilters.querySelector('.tire-extra-options').append(tirePairCard);
  }
  else wheelFit.attach(primaryFilters);
  secondaryFilters.closest('details').hidden = !schema.secondary.length;
  secondaryFilters.innerHTML = schema.secondary.map(field => {
    if (field === 'wheel_width') {
      const widths = ['Любая', ...Array.from({ length: 16 }, (_, index) => String(4.5 + index / 2))];
      return `<fieldset class="wheel-width-range">
        <legend class="range-label">Ширина диска, ″</legend>
        <div class="et-range">
          ${sizeGridControl(['От', 'width_from', widths], false)}
          ${sizeGridControl(['До', 'width_to', widths], false)}
        </div>
      </fieldset>`;
    }
    if (field === 'center_bore_min') return sizeGridControl(['ЦО от, мм', 'center_bore_min', ['Любое', ...wheelFit.centerBores()]], false);
    if (field === 'et') return '<div class="filter-control"><span class="range-label">Вылет ET, мм</span><div class="et-range"><input name="et_from" aria-label="Вылет от" placeholder="от" type="number" step="any"><input name="et_to" aria-label="Вылет до" placeholder="до" type="number" step="any"></div></div>';
    return control(field);
  }).join('');
  for (const sizePicker of filterForm.querySelectorAll('.tire-size-picker')) {
    const summary = sizePicker.querySelector('summary');
    function closePicker() {
      if (!sizePicker.open) return;
      summary.focus({ preventScroll: true });
      sizePicker.open = false;
    }
    sizePicker.addEventListener('change', () => setTimeout(closePicker, 0));
    sizePicker.addEventListener('keydown', event => {
      if (event.key === 'Escape' && sizePicker.open) {
        event.preventDefault();
        closePicker();
      }
    });
    sizePicker.addEventListener('focusout', event => {
      if (!sizePicker.contains(event.relatedTarget)) sizePicker.open = false;
    });
  }
  updateFilterButton();
}
function query(){const p=new URLSearchParams();for(const[k,raw]of new FormData(filterForm)){let v=String(raw).trim();if(k==='commercial')v=v==='Да'?'true':'';if(k==='studded')v=v==='Да'?'true':v==='Нет'?'false':'';if(v)p.set(k,v)}return p}
const catalogue = {products: [], page: 0, request: 0};
const pageSize = 9;
const pagination = document.getElementById('catalogPagination');
const previousPage = document.getElementById('previousCatalogPage');
const nextPage = document.getElementById('nextCatalogPage');
const pageStatus = document.getElementById('catalogPageStatus');
let wheelPhotos;

let catalogSource = '';
const wheelVariantNames = ['ШинСервис', '4Точки', 'КИК', 'Вершина', 'BaikalWheels', 'Poca', 'Дакар'];
const CATALOG_TIRE_SUPPLIERS = ['discovery', 'asia'];
const catalogSourceGroups = document.querySelectorAll('.catalog-sources');

function renderSourceButtons() {
  const count = state.view === 'wheels' ? wheelVariantNames.length : CATALOG_TIRE_SUPPLIERS.length;
  const buttons = [`<button type="button" data-source="" aria-pressed="${String(catalogSource === '')}">Все варианты</button>`]
    .concat(Array.from({length: count}, (_, index) => index + 1)
      .map(number => `<button type="button" data-source="${number}" aria-pressed="${String(catalogSource === String(number))}">Вариант ${number}</button>`));
  for (const group of catalogSourceGroups) group.innerHTML = buttons.join('');
}

for (const group of catalogSourceGroups) {
  group.addEventListener('click', event => {
    const button = event.target.closest('button[data-source]');
    if (!button || catalogSource === button.dataset.source) return;
    catalogSource = button.dataset.source;
    for (const option of document.querySelectorAll('.catalog-sources button')) {
      option.setAttribute('aria-pressed', String(option.dataset.source === catalogSource));
    }
    loadCatalog();
    if (group.nextElementSibling === pagination) catalogSourceGroups[0].scrollIntoView({block:'start'});
  });
}

async function loadCatalog() {
  const request = ++catalogue.request;
  const view = state.view;
  const cheapestFirst = view === 'tires' && tirePriceOrder.checked;
  pagination.hidden = true;
  resultCount.textContent = '';
  productGrid.innerHTML = '<p class="empty-state">Загружаем товары…</p>';
  try {
    const photos = view === 'wheels' && !window.alautoPreview
      ? (wheelPhotos ||= fetch('/assets/wheel-photos/index.json').then(r => r.ok ? r.json() : {}).catch(() => ({})))
      : {};
    const params = query();
    if (catalogSource) params.set('source', catalogSource);
    const rearSizes = view === 'tires' && includeTirePair.checked ? staggeredRearSizes(params) : [];
    const requests = [api(`/catalog/${view}?${params}`)];
    for (const size of rearSizes) {
      const other = new URLSearchParams(params);
      const [width, profile] = size.split('/');
      other.set('width', width);
      other.set('profile', profile);
      requests.push(api(`/catalog/tires?${other}`));
    }
    const [lists, manifest] = await Promise.all([Promise.all(requests), photos]);
    let products = lists.flat();
    if (view === 'wheels') {
      const min = Number(params.get('width_from') || -Infinity);
      const max = Number(params.get('width_to') || Infinity);
      const bore = Number(params.get('center_bore_min') || -Infinity);
      products = products.filter(({wheel}) =>
        wheel.width >= min && wheel.width <= max && wheel.center_bore >= bore);
    }
    if (request !== catalogue.request) return;
    catalogue.products = products.map(product => {
      const photo = manifest[product.id];
      return photo?.model === product.model && !product.image_url
        ? {...product, image_url: photo.url}
        : product;
    }).sort((left, right) => cheapestFirst
      ? Number(left.price) - Number(right.price)
      : Number(Boolean(right.image_url)) - Number(Boolean(left.image_url)));
    catalogue.page = 0;
    resultCount.textContent = `Найдено: ${products.length}`;
    renderCatalogPage();
  } catch (error) {
    if (request === catalogue.request) {
      productGrid.innerHTML = `<p class="empty-state">${esc(error.message)} Проверьте доступ к API.</p>`;
    }
  }
}

function renderCatalogPage() {
  const {products, page} = catalogue;
  const pageCount = Math.ceil(products.length / pageSize);
  renderProducts(products.slice(page * pageSize, (page + 1) * pageSize));
  pagination.hidden = pageCount < 2;
  previousPage.disabled = page === 0;
  nextPage.disabled = page + 1 >= pageCount;
  pageStatus.textContent = pageCount ? `Страница ${page + 1} из ${pageCount}` : '';
}

function changeCatalogPage(delta) {
  const target = catalogue.page + delta;
  if (target < 0 || target * pageSize >= catalogue.products.length) return;
  catalogue.page = target;
  renderCatalogPage();
  productGrid.scrollIntoView({block:'start'});
}
previousPage.onclick = () => changeCatalogPage(-1);
nextPage.onclick = () => changeCatalogPage(1);

const photoDialog = document.getElementById('photoDialog');
const photoFull = document.getElementById('photoFull');
const photoTitle = document.getElementById('photoTitle');
const photoStage = photoDialog.querySelector('.photo-stage');
let photoVersion = 0;
let enhancedPhotoUrl;

photoDialog.addEventListener('click', event => {
  if (event.target === photoDialog) photoDialog.close();
});
photoDialog.addEventListener('close', () => {
  if (photoDialog.open) return;
  photoVersion++;
  photoFull.removeAttribute('src');
  photoStage.style.removeProperty('--view-width');
  photoStage.style.removeProperty('--photo-ratio');
  photoStage.classList.remove('cover-supplier-mark');
  if (enhancedPhotoUrl) URL.revokeObjectURL(enhancedPhotoUrl);
  enhancedPhotoUrl = undefined;
});

function sharpenPhoto(context, width, height) {
  const frame = context.getImageData(0, 0, width, height);
  const source = new Uint8ClampedArray(frame.data);
  const stride = width * 4;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const pixel = y * stride + x * 4;
      if (source[pixel + 3] !== 255) continue;
      for (let channel = 0; channel < 3; channel++) {
        const i = pixel + channel;
        const horizontal = source[i - 4] + source[i + 4];
        const vertical = source[i - stride] + source[i + stride];
        const corners = source[i - stride - 4] + source[i - stride + 4] +
          source[i + stride - 4] + source[i + stride + 4];
        const blurred = (4 * source[i] + 2 * (horizontal + vertical) + corners) / 16;
        frame.data[i] = source[i] + .48 * (source[i] - blurred);
      }
    }
  }
  context.putImageData(frame, 0, 0);
}

async function showProductPhoto(img, name, coverSupplierMark) {
  const version = ++photoVersion;
  photoTitle.textContent = name;
  photoFull.alt = name;
  photoFull.src = img.currentSrc || img.src;
  photoDialog.showModal();
  try {
    await img.decode();
    if (version !== photoVersion || !photoDialog.open) return;
    const scale = Math.min(2, 500 / img.naturalWidth, 1000 / img.naturalHeight);
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    photoStage.style.setProperty('--view-width', `${width}px`);
    photoStage.style.setProperty('--photo-ratio', img.naturalWidth / img.naturalHeight);
    photoStage.classList.toggle('cover-supplier-mark', coverSupplierMark);
    if (scale <= 1) return;
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', {willReadFrequently:true});
    if (!context) return;
    context.imageSmoothingQuality = 'high';
    context.drawImage(img, 0, 0, width, height);
    sharpenPhoto(context, width, height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob || version !== photoVersion || !photoDialog.open) return;
    if (enhancedPhotoUrl) URL.revokeObjectURL(enhancedPhotoUrl);
    enhancedPhotoUrl = URL.createObjectURL(blob);
    photoFull.src = enhancedPhotoUrl;
  } catch (_) {
    // An external image without canvas access still opens with the visual watermark.
  }
}

function renderProducts(products) {
  const tires = state.view === 'tires';
  const template = document.getElementById(tires ? 'tireCardTemplate' : 'wheelCardTemplate');
  productGrid.replaceChildren();
  if (!products.length) {
    productGrid.innerHTML = '<p class="empty-state">По этому подбору товаров пока нет.</p>';
    return;
  }
  for (const product of products) {
    const card = template.content.cloneNode(true);
    const spec = tires ? product.tire : product.wheel;
    const name = product.brand === 'Литье' ? product.model : `${product.brand} ${product.model}`;
    const visual = card.querySelector('.product-visual');
    const photoButton = card.querySelector('.product-photo-button');
    const photoFrame = card.querySelector('.product-photo-frame');
    const img = card.querySelector('.product-image');
    if (product.image_url) {
      const coverSupplierMark = /(?:^|\/)assets\/wheel-photos\//.test(product.image_url);
      img.alt = name;
      img.loading = 'lazy';
      img.onload = () => {
        photoFrame.style.setProperty('--photo-ratio', img.naturalWidth / img.naturalHeight);
        photoFrame.classList.toggle('cover-supplier-mark', coverSupplierMark);
      };
      img.onerror = () => {
        visual.classList.remove('has-image');
        photoButton.hidden = true;
      };
      visual.classList.add('has-image');
      photoButton.hidden = false;
      photoButton.setAttribute('aria-label', `Увеличить фото: ${name}`);
      photoButton.onclick = () => showProductPhoto(img, name, coverSupplierMark);
      img.src = product.image_url;
    }
    if (tires) {
      card.querySelector('h3').textContent = `${spec.width}/${spec.profile} R${spec.diameter}`;
      card.querySelector('.product-name').textContent = name;
      card.querySelector('.season').textContent = spec.season;
      card.querySelector('.load-index').textContent = spec.load_index;
    } else {
      card.querySelector('h3').textContent = name;
      card.querySelector('.product-name').textContent = spec.color;
      card.querySelector('.diameter').textContent = `R${spec.diameter}`;
      card.querySelector('.bolt').textContent = `Разболтовка: ${spec.bolt_pattern}`;
    }
    card.querySelector('.stock').textContent = `${product.stock} шт`;
    card.querySelector('.price').textContent = money(product.price);
    card.querySelector('.order-button').onclick = () => openDrawer('orders', product);
    productGrid.append(card);
  }
}
function switchView(view) {
  state.view = view;
  document.querySelectorAll('.nav-link[data-view]').forEach(button => {
    const active = button.dataset.view === view;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  renderFilters();
  renderSourceButtons();
  loadCatalog();
}
const employeeArea = document.getElementById('employeeDrawer');
const publicSite = document.getElementById('publicSite');
const employeeContent = document.getElementById('employeeContent');
let workspaceRevision = 0;
let catalogScroll = 0;

function toggleDrawer(open) {
  if (open) catalogScroll = window.scrollY;
  else workspaceRevision++;
  publicSite.hidden = open;
  employeeArea.hidden = !open;
  window.scrollTo(0, open ? 0 : catalogScroll);
  if (!open) employeeEntry.focus({preventScroll:true});
}

const workspaceSections = {
  orders: {label:'Заказы', render:ordersView},
  suppliers: {label:'Поставщики', render:suppliersView},
  clients: {label:'Клиенты', render:clientsView},
  storage: {label:'Хранение шин', render:storageView},
  inventory: {label:'Номенклатура', render:inventoryView},
  mailing: {label:'Рассылки', render:mailingsView},
  employees: {label:'Сотрудники', render:employeesView}
};

function branchLabel(id) {
  const branch = state.branches.find(item => item.id === id);
  return branch ? branch.name : '';
}
function isAdmin() { return state.user?.role === 'admin'; }
function canEditBranch(branchId) { return isAdmin() || state.user?.branch_id === branchId; }

async function ensureBranches() {
  if (!state.branches.length) {
    try { state.branches = await api('/branches'); } catch (_) { state.branches = []; }
  }
  return state.branches;
}

function workspace() {
  const admin = state.user.role === 'admin';
  const access = document.querySelector('.role-switch');
  access.innerHTML = `<span class="login-hint">${esc(state.user.name)} · ${admin ? 'Администратор' : 'Сотрудник'}</span>
    <button type="button" class="logout-button" id="logout">Выйти</button>`;
  const tabs = document.querySelector('.employee-tabs');
  const sections = Object.entries(workspaceSections)
    .filter(([key]) => admin || !['mailing', 'employees'].includes(key));
  if (!sections.some(([key]) => key === state.tab)) state.tab = 'orders';
  const isPrimary = ([key]) => ['orders', 'clients'].includes(key);
  const primary = sections.filter(isPrimary);
  const additional = sections.filter(section => !isPrimary(section));
  const tabButton = ([key, section]) => {
    const active = state.tab === key;
    return `<button type="button" class="nav-link${active ? ' active' : ''}" data-tab="${key}" aria-pressed="${active}">${section.label}</button>`;
  };
  const expanded = additional.some(([key]) => key === state.tab);
  tabs.innerHTML = `${primary.map(tabButton).join('')}
    <details class="advanced-filters workspace-more"${expanded ? ' open' : ''}>
      <summary>Дополнительные разделы</summary>
      <div class="workspace-more-panel">${additional.map(tabButton).join('')}</div>
    </details>`;
  access.querySelector('#logout').onclick = () => {
    workspaceRevision++;
    state.user = null;
    if (!window.alautoPreview) localStorage.removeItem('alauto_session');
    loginView();
  };
  tabs.querySelectorAll('button').forEach(button => {
    button.onclick = () => {
      state.tab = button.dataset.tab;
      state.selected = null;
      workspace();
    };
  });
  employeeContent.innerHTML = '<p class="empty-state">Загрузка…</p>';
  ensureBranches().finally(() => {
    workspaceSections[state.tab].render(++workspaceRevision);
  });
}

const storageStatus = {stored:'На хранении', returned:'Выдано'};
let storageStatusFilter = '';
const orderStatus = {in_transit:'В пути', ready_for_pickup:'Готов к выдаче', completed:'Завершён'};
const suppliers = ['Из наличия', 'ШинСервис', '4точки', 'Вершина', 'Шинные Решения', 'ПинАвто', 'Asia tyres'];
let orderStatusFilter = 'in_transit';
let orderBranchFilter = ''; // '' — все филиалы, иначе ID филиала («Все заказы / Дискотека / АлАвто»)
const dateLabel = value => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('ru-RU');
};
const shortDate = value => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}`;
};
const receiveDateLabel = value => {
  const [year, month, day] = String(value).split('-');
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? `${day}.${month}.${year}` : dateLabel(value);
};
const plural = (count, forms) => {
  const mod10 = count % 10, mod100 = count % 100;
  return forms[(mod10 === 1 && mod100 !== 11) ? 0 : (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) ? 1 : 2];
};
function workspaceHeading(label, action, id) {
  return `<div class="section-heading workspace-heading"><h1>${label}</h1>
    <button type="button" class="primary-action" id="${id}">${action}</button></div><div id="formHost"></div>`;
}
function workspaceError(error, revision) {
  if (revision === workspaceRevision) employeeContent.innerHTML = `<p class="empty-state">${esc(error.message)}</p>`;
}
function statusTabs(counts, activeStatus, searching) {
  const choices = searching ? {'': 'Все', ...orderStatus} : orderStatus;
  return `<div class="catalog-sources order-status-tabs" role="group" aria-label="Статус заказов">${Object.entries(choices)
    .map(([value, label]) => `<button type="button" data-status-filter="${value}" aria-pressed="${activeStatus === value}">${label} <span class="tab-count">${value ? counts[value] : counts.in_transit + counts.ready_for_pickup + counts.completed}</span></button>`).join('')}</div>`;
}
function statusCounts(orders) {
  return orders.reduce((counts, order) => {
    counts[order.status] = (counts[order.status] || 0) + 1;
    return counts;
  }, {in_transit: 0, ready_for_pickup: 0, completed: 0});
}

function orderCard(order, client, inCompletedSection) {
  const previewCount = 3;
  const remaining = order.items.length - previewCount;
  const moreLabel = `+ ещё ${remaining} ${plural(remaining, ['позиция', 'позиции', 'позиций'])}`;
  const lines = order.items.map((item, index) => {
    const name = esc(item.name);
    return `<li class="order-item"${index >= previewCount ? ' data-extra-order-item hidden' : ''}>
      <div class="order-item-description">
        <small>${esc(item.supplier || 'Поставщик не указан')}</small>
        <span class="order-item-name" title="${name}">${name}</span>
      </div>
      <strong>${esc(item.quantity)} шт. × ${money(item.unit_price)} ₽</strong>
    </li>`;
  });
  const fallback = esc(order.comment || 'Содержимое не указано');
  const contents = lines.length ? lines.join('')
    : `<li class="order-item"><span class="order-item-name" title="${fallback}">${fallback}</span></li>`;
  const editable = canEditBranch(order.branch_id);
  return `<article class="order-ticket" data-order-ticket="${order.id}">
    <header>
      <div class="ticket-title">
        <button type="button" data-order-id="${order.id}" aria-label="Открыть заказ №${order.id}">Заказ №${order.id}</button>
        <span class="ticket-date">${esc(shortDate(order.created_at))}</span>
        ${branchLabel(order.branch_id) ? `<span class="branch-tag">${esc(branchLabel(order.branch_id))}</span>` : ''}
      </div>
      <div class="status-switch order-actions" role="group" aria-label="Действия заказа №${order.id}">
        <button type="button" data-print-order="${order.id}" aria-label="Печать заказа №${order.id}">Печать</button>
        ${Object.entries(orderStatus).map(([value, label]) => `<button type="button" data-set-status="${value}" aria-pressed="${order.status === value}"${editable ? '' : ' disabled'}>${label}</button>`).join('')}
      </div>
      ${inCompletedSection && editable ? `<button type="button" class="ghost-action danger-action order-delete" data-delete-order="${order.id}">Удалить заказ</button>` : ''}
    </header>
    <div class="ticket-contents">
      <ul class="ticket-items" id="order-items-${order.id}" aria-label="Содержимое заказа">${contents}</ul>
      ${remaining > 0 ? `<button type="button" class="order-more" data-order-more="${moreLabel}" aria-expanded="false" aria-controls="order-items-${order.id}">${moreLabel}</button>` : ''}
    </div>
    <footer>
      <span class="ticket-phone${order.phone_marked ? ' is-faded' : ''}">
        <strong>${esc(client?.phone || 'Телефон не указан')}</strong>
        ${editable ? `<button type="button" class="phone-flag${order.phone_marked ? ' checked' : ''}" data-phone-flag="${order.id}" aria-pressed="${order.phone_marked ? 'true' : 'false'}" title="Пометить телефон (номер станет полупрозрачным)" aria-label="Галочка у телефона заказа №${order.id}">✓</button>` : ''}
      </span>
      <div class="ticket-client">
        <span>${esc(client?.name || 'Клиент не указан')}</span>
        ${client?.code ? `<button type="button" class="client-link" data-client-card="${order.client_id}" aria-label="Открыть клиента ${esc(client.code)}">${esc(client.code)}</button>` : ''}
      </div>
      <div class="ticket-totals">
        <small>Остаток ${money(order.remainder)} ₽</small>
        ${order.expected_receive_date ? `<span class="ticket-receive-date">Ориентировочно до ${esc(receiveDateLabel(order.expected_receive_date))}</span>` : ''}
      </div>
    </footer>
  </article>`;
}

function showOrderPrint(order) {
  for (const existing of document.querySelectorAll('dialog.print-dialog')) {
    existing.close();
    existing.remove();
  }
  const dialog = document.createElement('dialog');
  dialog.className = 'print-dialog order-print-dialog';
  dialog.setAttribute('aria-labelledby', 'printTitle');
  const sourceItems = order.items.length ? order.items : [{name:order.comment || '', quantity:1, unit_price:'0'}];
  const printMoney = value => (Number(value) || 0).toLocaleString('ru-RU', {minimumFractionDigits:2, maximumFractionDigits:2});
  const printHeader = () => `<header class="print-header">
    <img class="print-logo" src="assets/logo.png" alt="АлАвто">
    <div class="print-company"><strong>Заказ №${order.id}</strong><span>тел: (8652) 58-06-41</span></div>
    <div class="print-meta"><time>${esc(dateLabel(order.created_at))}</time></div>
  </header>`;
  const printSignatures = () => `<footer class="print-signatures">
    <div class="print-issued"><span class="print-signature-line">Подпись <i></i></span><span>Выдал: <b>Алгачян А.В.</b></span></div>
  </footer>`;
  const noteRows = () => Array.from({length:3}, () => '<tr class="print-note-row"><td colspan="5">&nbsp;</td><td class="print-row-actions"></td></tr>').join('');
  const printLine = (item = {}, index = 0) => {
    const quantity = item.quantity ?? 1;
    const price = item.unit_price ?? '0';
    const sum = Number(quantity || 0) * Number(price || 0);
    return `<tr data-print-item>
      <td class="print-row-number">${index + 1}</td>
      <td><textarea name="print_item_name" class="print-item-name" rows="1" maxlength="300" aria-label="Наименование позиции">${esc(item.name || '')}</textarea></td>
      <td><input name="print_quantity" type="number" min="1" max="999" step="1" value="${esc(quantity)}" aria-label="Количество"></td>
      <td><input name="print_unit_price" type="number" min="0" max="9999999999.99" step="0.01" inputmode="decimal" value="${esc(price)}" aria-label="Цена за штуку"></td>
      <td data-print-sum>${money(sum)} ₽</td>
      <td class="print-row-actions"><button type="button" data-print-remove-item aria-label="Удалить позицию">×</button></td>
    </tr>`;
  };
  const tableHead = '<thead><tr><th>№</th><th>Наименование</th><th>К-во</th><th>Цена, ₽</th><th>Сумма, ₽</th><th class="print-row-actions"></th></tr></thead>';
  dialog.innerHTML = `<div class="print-toolbar">
    <div><h2 id="printTitle">Печать заказа №${order.id}</h2><p>Можно изменить позиции перед отправкой на печать.</p></div>
    <div class="print-toolbar-actions"><button type="button" class="ghost-action" data-close-print>Закрыть</button><button type="button" class="primary-action" data-print-document>Печать / PDF</button></div>
  </div>
  <div class="print-edit-actions" aria-label="Добавление позиций">
    <button type="button" class="ghost-action" data-print-add-item>+ Добавить позицию</button>
  </div>
  <form class="print-form" data-print-form>
    <article class="print-sheet">
      <section class="print-copy">
        <div class="print-copy-content">
          ${printHeader()}
          <table class="print-items">${tableHead}<tbody>${sourceItems.map((item, index) => printLine(item, index)).join('')}${noteRows()}</tbody></table>
          <div class="print-bottom">
            <section class="print-totals">
              <label>Итого, ₽<input name="print_total" type="number" min="0" max="9999999999.99" step="0.01" inputmode="decimal" value="${esc(order.total_amount ?? '0')}" required><strong class="print-formatted-total" data-print-total></strong></label>
              <label>Задаток, ₽<input name="print_deposit" type="number" min="0" max="9999999999.99" step="0.01" inputmode="decimal" value="${esc(order.deposit ?? '0')}" required><strong class="print-formatted-total" data-print-deposit></strong></label>
              <div>Остаток, ₽<strong data-print-remainder>0 ₽</strong></div>
            </section>
            ${printSignatures()}
          </div>
        </div>
      </section>
    </article>
  </form>`;
  document.body.append(dialog);
  const form = dialog.querySelector('[data-print-form]');
  const itemsHost = form.querySelector('.print-copy .print-items tbody');
  const total = form.querySelector('[name=print_total]');
  const deposit = form.querySelector('[name=print_deposit]');
  const resizeName = field => { field.style.height = 'auto'; field.style.height = Math.max(22, field.scrollHeight) + 'px'; };
  const fitCopy = () => {
    const copy = form.querySelector('.print-copy');
    const content = copy.querySelector('.print-copy-content');
    content.style.transform = '';
    content.style.width = '100%';
    const styles = getComputedStyle(copy);
    const available = copy.clientHeight - parseFloat(styles.paddingTop) - parseFloat(styles.paddingBottom);
    const needed = content.scrollHeight;
    if (needed > available + 1) {
      const ratio = available / needed;
      content.style.width = `${100 / ratio}%`;
      content.style.transformOrigin = 'top left';
      content.style.transform = `scale(${ratio})`;
    }
  };
  const recalc = (updateTotal = true) => {
    let sum = 0;
    const rows = [...itemsHost.querySelectorAll('[data-print-item]')];
    rows.forEach((row, index) => {
      const quantity = Number(row.querySelector('[name=print_quantity]').value) || 0;
      const price = Number(row.querySelector('[name=print_unit_price]').value) || 0;
      const lineSum = quantity * price;
      sum += lineSum;
      row.querySelector('.print-row-number').textContent = index + 1;
      row.querySelector('[data-print-sum]').textContent = money(lineSum) + ' ₽';
    });
    if (updateTotal && !total.dataset.manual) total.value = sum ? sum.toFixed(2) : '';
    form.querySelector('[data-print-total]').textContent = printMoney(total.value) + ' ₽';
    form.querySelector('[data-print-deposit]').textContent = printMoney(deposit.value) + ' ₽';
    form.querySelector('[data-print-remainder]').textContent = money(Math.max(0, (Number(total.value) || 0) - (Number(deposit.value) || 0))) + ' ₽';
    fitCopy();
  };
  const initialSum = sourceItems.reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.unit_price || 0), 0);
  total.dataset.manual = Math.round(Number(order.total_amount || 0) * 100) === Math.round(initialSum * 100) ? '' : 'true';
  total.oninput = () => { total.dataset.manual = total.value === '' ? '' : 'true'; recalc(false); };
  deposit.oninput = () => recalc(false);
  itemsHost.addEventListener('input', event => {
    if (event.target.name === 'print_item_name') resizeName(event.target);
    if (['print_quantity', 'print_unit_price'].includes(event.target.name)) recalc();
    else if (event.target.name === 'print_item_name') fitCopy();
  });
  itemsHost.addEventListener('click', event => {
    const remove = event.target.closest('[data-print-remove-item]');
    if (!remove) return;
    const row = remove.closest('[data-print-item]');
    if (itemsHost.querySelectorAll('[data-print-item]').length === 1) {
      row.outerHTML = printLine();
      resizeName(itemsHost.querySelector('[name=print_item_name]'));
    } else row.remove();
    recalc();
  });
  dialog.querySelector('[data-print-add-item]').onclick = () => {
    const firstNote = itemsHost.querySelector('.print-note-row');
    if (firstNote) firstNote.insertAdjacentHTML('beforebegin', printLine({quantity:1, unit_price:'0'}));
    else itemsHost.insertAdjacentHTML('beforeend', printLine({quantity:1, unit_price:'0'}));
    const name = [...itemsHost.querySelectorAll('[data-print-item]')].at(-1).querySelector('[name=print_item_name]');
    resizeName(name);
    name.focus();
    recalc();
  };
  const beforePrint = () => {
    for (const field of form.querySelectorAll('[name=print_item_name]')) resizeName(field);
    recalc(false);
    fitCopy();
  };
  window.addEventListener('beforeprint', beforePrint);
  window.addEventListener('resize', fitCopy);
  const cleanup = () => {
    window.removeEventListener('beforeprint', beforePrint);
    window.removeEventListener('resize', fitCopy);
    dialog.remove();
  };
  dialog.addEventListener('close', cleanup);
  dialog.addEventListener('click', event => {
    if (event.target === dialog) {
      dialog.close();
      cleanup();
    }
  });
  dialog.querySelector('[data-close-print]').onclick = () => {
    dialog.close();
    cleanup();
  };
  dialog.querySelector('[data-print-document]').onclick = () => { beforePrint(); window.print(); };
  form.onsubmit = event => event.preventDefault();
  dialog.showModal();
  for (const field of form.querySelectorAll('[name=print_item_name]')) resizeName(field);
  recalc(false);
  requestAnimationFrame(fitCopy);
  dialog.querySelector('[data-close-print]').focus({preventScroll:true});
  dialog.scrollTop = 0;
}

async function ordersView(revision) {
  try {
    const [orders, clients] = await Promise.all([api('/orders'), api('/clients')]);
    if (revision !== workspaceRevision) return;
    const people = new Map(clients.map(client => [client.id, client]));
    employeeContent.innerHTML = `<div class="section-heading workspace-heading"><h1>Заказы</h1></div>
      <label class="field client-search">Поиск<input id="orderSearch" type="search" placeholder="ID, клиент или содержимое заказа" autocomplete="off"></label>
      <div id="orderTabs"></div><div id="branchTabs"></div><div id="formHost"></div>
      <div class="order-board" id="orderBoard"><button type="button" id="newOrder" class="order-new"><b aria-hidden="true">＋</b>Новый заказ</button></div>
      <p class="empty-state" id="orderEmpty" hidden>В этом статусе заказов пока нет.</p>`;
    const board = employeeContent.querySelector('#orderBoard');
    const tabs = employeeContent.querySelector('#orderTabs');
    const search = employeeContent.querySelector('#orderSearch');
    const empty = employeeContent.querySelector('#orderEmpty');
    const newOrder = board.querySelector('#newOrder');
    const branchTabsHost = employeeContent.querySelector('#branchTabs');
    function branchTabsMarkup(statusOrders) {
      const counts = statusOrders.reduce((map, order) => {
        map[order.branch_id] = (map[order.branch_id] || 0) + 1;
        return map;
      }, {});
      const tabsList = [{id:'', label:'Все заказы'}, ...state.branches.map(branch => ({id:String(branch.id), label:branch.name}))];
      return `<div class="catalog-sources order-branch-tabs" role="group" aria-label="Филиал заказа">${tabsList.map(tab =>
        `<button type="button" data-branch-filter="${tab.id}" aria-pressed="${String(orderBranchFilter) === tab.id}">${esc(tab.label)} <span class="tab-count">${tab.id === '' ? statusOrders.length : (counts[tab.id] || 0)}</span></button>`).join('')}</div>`;
    }
    const searchTerm = () => search.value.trim().toLocaleLowerCase('ru-RU').replace(/^№\s*/, '');
    let searchStatus = '';
    function render() {
      const term = searchTerm();
      const activeStatus = term ? searchStatus : orderStatusFilter;
      const matching = term ? orders.filter(order => [
        order.id, people.get(order.client_id)?.name, order.comment, ...order.items.map(item => item.name)
      ].some(value => String(value ?? '').toLocaleLowerCase('ru-RU').includes(term))) : orders;
      tabs.innerHTML = statusTabs(statusCounts(matching), activeStatus, Boolean(term));
      const statusMatching = activeStatus ? matching.filter(order => order.status === activeStatus) : matching;
      branchTabsHost.innerHTML = branchTabsMarkup(statusMatching);
      board.querySelectorAll('.order-ticket').forEach(node => node.remove());
      const visible = statusMatching.filter(order => orderBranchFilter === '' || String(order.branch_id) === String(orderBranchFilter))
        .sort((left, right) => right.id - left.id);
      newOrder.insertAdjacentHTML('afterend', visible.map(order => orderCard(order, people.get(order.client_id), activeStatus === 'completed')).join(''));
      empty.hidden = visible.length > 0;
      empty.textContent = term ? 'По запросу заказы не найдены.' : 'В этом статусе заказов пока нет.';
    }
    newOrder.onclick = () => orderForm(null, clients, revision);
    search.oninput = () => { searchStatus = ''; render(); };
    window.onClientsUpdated = render;
    tabs.onclick = event => {
      const button = event.target.closest('[data-status-filter]');
      if (!button) return;
      if (searchTerm()) searchStatus = button.dataset.statusFilter;
      else orderStatusFilter = button.dataset.statusFilter;
      render();
    };
    branchTabsHost.onclick = event => {
      const button = event.target.closest('[data-branch-filter]');
      if (!button || button.dataset.branchFilter === String(orderBranchFilter)) return;
      orderBranchFilter = button.dataset.branchFilter;
      render();
    };
    board.onclick = event => {
      const ticket = event.target.closest('[data-order-ticket]');
      const more = event.target.closest('[data-order-more]');
      if (more && ticket) {
        const expanded = more.getAttribute('aria-expanded') === 'true';
        for (const item of ticket.querySelectorAll('[data-extra-order-item]')) item.hidden = expanded;
        more.setAttribute('aria-expanded', String(!expanded));
        more.textContent = expanded ? more.dataset.orderMore : 'Свернуть позиции';
        return;
      }
      const remove = event.target.closest('[data-delete-order]');
      if (remove) {
        const orderId = Number(remove.dataset.deleteOrder);
        if (!confirm(`Удалить завершённый заказ №${orderId}?`)) return;
        remove.disabled = true;
        api('/orders/' + orderId, {method:'DELETE'})
          .then(() => {
            const index = orders.findIndex(order => order.id === orderId);
            if (index >= 0) orders.splice(index, 1);
            render();
            message(`Заказ №${orderId} удалён.`, 'success');
          })
          .catch(error => { remove.disabled = false; message(error.message); });
        return;
      }
      const printButton = event.target.closest('[data-print-order]');
      if (printButton) {
        const order = orders.find(order => order.id === Number(printButton.dataset.printOrder));
        if (order) showOrderPrint(order);
        return;
      }
      const phoneFlag = event.target.closest('[data-phone-flag]');
      if (phoneFlag && ticket) {
        const orderId = Number(phoneFlag.dataset.phoneFlag);
        const current = orders.find(order => order.id === orderId);
        if (!current) return;
        api(`/orders/${orderId}/phone-flag`, {method:'PATCH', body: JSON.stringify({value: !current.phone_marked})})
          .then(updated => {
            const index = orders.findIndex(order => order.id === orderId);
            if (index >= 0) orders[index] = updated;
            render();
          })
          .catch(error => message(error.message));
        return;
      }
      const toggle = event.target.closest('[data-set-status]');
      if (toggle && ticket) {
        const orderId = Number(ticket.dataset.orderTicket);
        const next = toggle.dataset.setStatus;
        toggle.closest('.status-switch').classList.add('is-busy');
        api(`/orders/${orderId}/status`, {method:'PATCH', body: JSON.stringify({status: next})})
          .then(updated => {
            const index = orders.findIndex(order => order.id === orderId);
            if (index >= 0) orders[index] = updated;
            render();
            message(`Заказ №${orderId}: ${orderStatus[next].toLowerCase()}.`, 'success');
          })
          .catch(error => { message(error.message); render(); });
        return;
      }
      const clientButton = event.target.closest('[data-client-card]');
      if (clientButton) {
        showClientCard(people.get(Number(clientButton.dataset.clientCard)), revision, clients);
        return;
      }
      const open = event.target.closest('[data-order-id]');
      if (ticket && (open || !event.target.closest('a, button, input, select, textarea, label'))) {
        const order = orders.find(order => order.id === Number(ticket.dataset.orderTicket));
        if (order) orderForm(null, clients, revision, order);
      }
    };
    render();
    if (state.selected) {
      orderForm(state.selected, clients, revision);
      state.selected = null;
    } else {
      // Кабинет открывается сразу на списке заказов.
      requestAnimationFrame(() => board.scrollIntoView({block:'start'}));
    }
  } catch (error) {
    workspaceError(error, revision);
  }
}

async function employeesView(revision) {
  try {
    const [users, branches] = await Promise.all([api('/users'), ensureBranches()]);
    if (revision !== workspaceRevision) return;
    employeeContent.innerHTML = `<div class="section-heading workspace-heading"><h1>Сотрудники</h1>
      <button type="button" class="primary-action" id="newEmployee">+ Сотрудник</button></div>
      <div id="formHost"></div>
      <div class="employee-board">${users.map(user => employeeCard(user)).join('')}</div>`;
    employeeContent.querySelector('#newEmployee').onclick = () => employeeForm(revision, null);
    const board = employeeContent.querySelector('.employee-board');
    board.onclick = event => {
      const edit = event.target.closest('[data-edit-user]');
      if (edit) {
        employeeForm(revision, users.find(user => user.id === Number(edit.dataset.editUser)));
        return;
      }
      const remove = event.target.closest('[data-delete-user]');
      if (remove && confirm('Удалить сотрудника?')) {
        api('/users/' + remove.dataset.deleteUser, {method:'DELETE'})
          .then(() => { message('Сотрудник удалён.', 'success'); workspace(); })
          .catch(error => message(error.message));
      }
    };
  } catch (error) {
    workspaceError(error, revision);
  }
}

function employeeCard(user) {
  const role = user.role === 'admin' ? 'Администратор' : 'Сотрудник';
  const branch = user.role === 'admin' ? 'Все филиалы' : (branchLabel(user.branch_id) || '—');
  return `<article class="order-ticket employee-ticket" data-user-id="${user.id}">
    <div class="card-line"><h3>${esc(user.name)}</h3><span class="diameter">${role}</span></div>
    <p class="employee-login">Логин: <b>${esc(user.login)}</b></p>
    <p class="employee-branch">Филиал: <b>${esc(branch)}</b></p>
    <div class="form-actions employee-actions">
      <button type="button" class="ghost-action" data-edit-user="${user.id}">Изменить</button>
      <button type="button" class="ghost-action danger-action" data-delete-user="${user.id}">Удалить</button>
    </div>
  </article>`;
}

function employeeForm(revision, user = null) {
  const host = document.getElementById('formHost');
  const branchOptions = state.branches.map(branch =>
    `<option value="${branch.id}" ${user?.branch_id === branch.id ? 'selected' : ''}>${esc(branch.name)}</option>`).join('');
  host.innerHTML = `<form class="modal" id="employeeForm"><h2>${user ? 'Карточка сотрудника' : 'Новый сотрудник'}</h2>
    <div class="form-fields">
      <label class="field">Имя *<input name="name" maxlength="120" required value="${esc(user?.name ?? '')}"></label>
      <label class="field">Логин *<input name="login" maxlength="64" required value="${esc(user?.login ?? '')}"></label>
      <label class="field">Пароль ${user ? '<small>оставьте пустым, чтобы не менять</small>' : '*'}<input name="password" type="password" autocomplete="new-password" ${user ? '' : 'required'} minlength="4"></label>
      <label class="field">Роль<select name="role">
        <option value="employee" ${user?.role !== 'admin' ? 'selected' : ''}>Сотрудник</option>
        <option value="admin" ${user?.role === 'admin' ? 'selected' : ''}>Администратор</option>
      </select></label>
      <label class="field">Филиал<select name="branch_id">
        <option value="">—</option>${branchOptions}
      </select></label>
    </div>
    <p class="form-error" role="alert" hidden></p>
    <div class="form-actions"><button type="button" class="ghost-action" data-close-employee>Отмена</button>
      <button type="submit" class="primary-action">${user ? 'Сохранить' : 'Создать сотрудника'}</button></div></form>`;
  const form = host.querySelector('form');
  form.querySelector('[data-close-employee]').onclick = () => host.replaceChildren();
  form.onsubmit = event => {
    event.preventDefault();
    const values = new FormData(form);
    const payload = {name: values.get('name').trim(), login: values.get('login').trim(),
      password: values.get('password') || null, role: values.get('role'),
      branch_id: values.get('branch_id') ? Number(values.get('branch_id')) : null};
    submitWorkspaceForm(form, revision, user ? '/users/' + user.id : '/users', payload,
      user ? 'Сотрудник обновлён.' : 'Сотрудник создан.', user ? 'PUT' : 'POST');
  };
  form.elements.name.focus();
}

async function suppliersView(revision) {
  try {
    const suppliers = await api('/suppliers');
    if (revision !== workspaceRevision) return;
    const admin = state.user.role === 'admin';
    employeeContent.innerHTML = `<div class="section-heading workspace-heading"><h1>Поставщики</h1>
        <button type="button" class="primary-action" id="newSupplier">+ Поставщик</button></div>
      <div id="formHost"></div>
      <div class="order-board supplier-board" id="supplierBoard">${suppliers.map(supplier => supplierCard(supplier, admin)).join('')}</div>
      <p class="notice supplier-hint">Excel: .xls, .xlsx, .xlsm — колонки находятся по заголовкам, размер берётся из наименования; диски распознаются по «R» и разболтовке (7.5 R18 5x112). Остатки по API: <b>POST /api/ingest/{код}</b> с заголовком <b>X-API-Key</b>.</p>`;
    const board = employeeContent.querySelector('#supplierBoard');
    employeeContent.querySelector('#newSupplier').onclick = () => supplierForm(revision);
    board.onchange = event => {
      const select = event.target.closest('[data-wheel-source]');
      if (select) {
        const card = select.closest('[data-supplier-id]');
        const supplier = suppliers.find(item => item.id === Number(card.dataset.supplierId));
        setSupplierWheelSource(supplier, select.value, revision);
        return;
      }
      const input = event.target.closest('[data-stock-file]');
      const card = input?.closest('[data-supplier-id]');
      if (!input?.files[0] || !card) return;
      const supplier = suppliers.find(item => item.id === Number(card.dataset.supplierId));
      previewSupplierStock(supplier, input.files[0], revision);
      input.value = '';
    };
    board.onclick = event => {
      const button = event.target.closest('[data-issue-key]');
      if (!button) return;
      const card = button.closest('[data-supplier-id]');
      const supplier = suppliers.find(item => item.id === Number(card.dataset.supplierId));
      issueSupplierKey(supplier, revision);
    };
  } catch (error) {
    workspaceError(error, revision);
  }
}

function supplierCard(supplier, admin) {
  const tireVariant = Number(supplier.tire_variant);
  const variantControl = tireVariant
    ? `<span class="diameter">Шины: вариант ${tireVariant}</span>`
    : (admin ? `<label class="field supplier-variant-field"><span class="eyebrow">Вариант дисков</span>
        <select data-wheel-source="${supplier.id}">
          <option value="">Без варианта</option>
          ${wheelVariantNames.map((_, index) => `<option value="${index + 1}"${supplier.wheel_sources === index + 1 ? ' selected' : ''}>Вариант ${index + 1}</option>`).join('')}
        </select></label>`
      : (supplier.wheel_sources ? `<span class="diameter">Диски: вариант ${supplier.wheel_sources}</span>` : ''));
  return `<article class="order-ticket supplier-card" data-supplier-id="${supplier.id}">
    <div class="card-line"><h3>${esc(supplier.name)}</h3>${variantControl}</div>
    <label class="supplier-upload">
      <span class="eyebrow">Загрузить остатки из Excel</span>
      <input type="file" accept=".xls,.xlsx,.xlsm" data-stock-file>
    </label>
    <div class="supplier-key">
      <span class="supplier-key-status">${supplier.has_key ? 'Ключ API выдан' : 'Ключ API не выдан'}</span>
      ${admin ? '<button type="button" class="ghost-action" data-issue-key>Ключ API</button>' : ''}
    </div>
    <p class="supplier-sync">${supplier.last_sync_at ? `Список от ${esc(dateLabel(supplier.last_sync_at))} · ${esc(supplier.last_rows_ok)} ${plural(supplier.last_rows_ok || 0, ['строка', 'строки', 'строк'])}` : 'Списков пока нет'}</p>
  </article>`;
}

async function setSupplierWheelSource(supplier, value, revision) {
  try {
    await api(`/suppliers/${supplier.id}/wheel-sources?wheel_sources=${value}`, {method: 'PUT'});
    if (revision === workspaceRevision) suppliersView(revision);
    message(value ? `«${supplier.name}» — вариант ${value} в каталоге дисков.` : `Вариант дисков снят: «${supplier.name}».`, 'success');
  } catch (error) {
    message(error.message);
    suppliersView(revision);
  }
}

async function previewSupplierStock(supplier, file, revision) {
  const host = document.getElementById('formHost');
  if (!host || !supplier) return;
  host.innerHTML = '<p class="notice">Разбираем файл…</p>';
  try {
    const upload = new FormData();
    upload.append('file', file);
    const preview = await api(`/suppliers/${supplier.id}/stock/preview`, {method:'POST', body: upload});
    if (revision !== workspaceRevision) return;
    host.innerHTML = `<form class="modal stock-preview" data-stock-preview>
      <h2>Проверка файла</h2>
      <p class="notice">${esc(supplier.name)} · ${esc(preview.filename || file.name)} · наценка ${money(supplier.markup_percent)}% · найдено колонок: ${esc(Object.keys(preview.columns || {}).length)}</p>
      ${preview.valid_rows.length ? `<div class="workspace-table stock-table"><table class="data-table"><thead><tr><th>Стр.</th><th>Тип</th><th>Бренд</th><th>Наименование</th><th>Размер</th><th>Сезон / разболтовка</th><th>Цена поставщика</th><th>С наценкой</th><th>Ост.</th></tr></thead><tbody>${preview.valid_rows.map(row => `<tr>
        <td>${esc(row.row)}</td><td>${row.kind === 'wheel' ? 'Диск' : 'Шина'}</td><td>${esc(row.brand)}</td><td>${esc(row.model)}</td>
        <td>${row.kind === 'wheel' ? `${esc(row.width)} R${esc(row.diameter)}` : `${esc(row.width)}/${esc(row.profile)} R${esc(row.diameter)}`}</td>
        <td>${esc(row.kind === 'wheel' ? (row.bolt_pattern || '—') : row.season)}</td>
        <td>${money(row.price)} ₽</td><td>${money(Number(row.price) * (1 + Number(supplier.markup_percent) / 100))} ₽</td><td>${esc(row.stock)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty-state">Подходящих строк нет.</p>'}
      ${preview.errors.length ? `<div class="import-errors"><b>Ошибки (${preview.errors.length}):</b><ul>${preview.errors.map(error => `<li>строка ${esc(error.row)} — ${esc(error.message)}</li>`).join('')}</ul></div>` : ''}
      <p class="form-error" role="alert" hidden></p>
      <div class="form-actions"><button type="button" class="ghost-action" data-cancel-stock>Отмена</button>
        <button type="submit" class="primary-action" ${preview.valid_rows.length ? '' : 'disabled'}>Загрузить ${preview.valid_rows.length} ${plural(preview.valid_rows.length, ['строку', 'строки', 'строк'])}</button></div>
    </form>`;
    const form = host.querySelector('[data-stock-preview]');
    form.querySelector('[data-cancel-stock]').onclick = () => host.replaceChildren();
    form.onsubmit = event => {
      event.preventDefault();
      submitWorkspaceForm(form, revision, `/suppliers/${supplier.id}/stock/confirm`,
        {filename: preview.filename, rows: preview.valid_rows}, `Остатки «${supplier.name}» обновлены.`, 'POST');
    };
  } catch (error) {
    host.innerHTML = `<p class="empty-state">${esc(error.message)}</p>`;
  }
}

async function issueSupplierKey(supplier, revision) {
  const host = document.getElementById('formHost');
  if (!host || !supplier) return;
  try {
    const result = await api(`/suppliers/${supplier.id}/key`, {method:'POST', body: JSON.stringify({})});
    if (revision !== workspaceRevision) return;
    host.innerHTML = `<div class="modal"><h2>API-ключ · ${esc(supplier.name)}</h2>
      <p class="notice">Ключ показывается один раз — передайте его поставщику. Прежний ключ сразу перестаёт работать.</p>
      <p class="notice">Адрес приёма: <b>POST ${esc(result.ingest_url)}</b></p>
      <code class="api-key">${esc(result.api_key)}</code>
      <div class="form-actions"><button type="button" class="ghost-action" data-copy-key>Копировать</button>
        <button type="button" class="primary-action" data-close-key>Готово</button></div></div>`;
    host.querySelector('[data-close-key]').onclick = () => { host.replaceChildren(); workspace(); };
    host.querySelector('[data-copy-key]').onclick = async () => {
      try {
        await navigator.clipboard.writeText(result.api_key);
        message('Ключ скопирован.', 'success');
      } catch (_) { message('Скопируйте ключ вручную.'); }
    };
  } catch (error) {
    message(error.message);
  }
}

function supplierForm(revision) {
  const host = document.getElementById('formHost');
  host.innerHTML = `<form class="modal" id="supplierForm"><h2>Новый поставщик</h2>
    <div class="form-fields">
      <label class="field">Название *<input name="name" maxlength="120" required placeholder="Например: ШинСервис"></label>
      <label class="field">Наценка, %<input name="markup_percent" type="number" min="0" max="100" step="0.01" value="25" required></label>
    </div>
    <p class="form-error" role="alert" hidden></p>
    <div class="form-actions"><button type="button" class="ghost-action" data-close-supplier>Отмена</button>
      <button type="submit" class="primary-action">Создать</button></div></form>`;
  const form = host.querySelector('form');
  form.querySelector('[data-close-supplier]').onclick = () => host.replaceChildren();
  form.onsubmit = event => {
    event.preventDefault();
    const values = new FormData(form);
    submitWorkspaceForm(form, revision, '/suppliers', {name: values.get('name').trim(), markup_percent: values.get('markup_percent')}, 'Поставщик добавлен.', 'POST');
  };
  form.elements.name.focus();
}

function clientFactsMarkup(orders) {
  const list = orders || [];
  const total = list.reduce((sum, order) => sum + Number(order.total_amount || 0), 0);
  return `<dl class="client-facts">
    <div><dt>Заказов</dt><dd>${orders ? orders.length : '—'}</dd></div>
    <div><dt>На сумму</dt><dd>${orders ? money(total) + ' ₽' : '—'}</dd></div>
  </dl>`;
}
function clientHistoryMarkup(orders) {
  const rows = (orders || []).map(order => {
    const contents = (order.items || []).map(item => item.name).filter(Boolean).join(', ') || order.comment || '—';
    const suppliersList = (order.items || []).map(item => item.supplier).filter(Boolean).join(', ') || order.supplier || '—';
    return `<tr data-order-row="${order.id}">
      <td>№${esc(order.id)}</td><td>${esc(dateLabel(order.created_at))}</td>
      <td>${esc(suppliersList)}</td>
      <td class="client-order-contents">${esc(contents)}</td>
      <td>${money(order.total_amount)} ₽</td>
      <td><span class="status">${esc(orderStatus[order.status] || order.status)}</span></td>
    </tr>`;
  }).join('');
  return `<section class="client-history"><h3>История заказов</h3>${orders === null
    ? '<p class="notice">Загружаем историю заказов…</p>'
    : rows ? `<div class="workspace-table"><table class="data-table"><thead><tr><th>Заказ</th><th>Дата</th><th>Поставщик</th><th>Содержимое</th><th>Сумма</th><th>Статус</th></tr></thead><tbody>${rows}</tbody></table></div>`
    : '<p class="notice">Заказов пока нет.</p>'}</section>`;
}
function clientCardMarkup(client, orders) {
  const branchSwitch = isAdmin() && state.branches.length ? `<div class="client-branch-switch">
      <span class="eyebrow">Филиал клиента</span>
      <div class="segmented" role="group" aria-label="Филиал клиента">${state.branches.map(branch =>
        `<button type="button" data-set-branch="${branch.id}" aria-pressed="${client.branch_id === branch.id}">${esc(branch.name)}</button>`).join('')}</div>
    </div>` : '';
  return `<div class="client-card">
    <div class="client-card-heading">
      <div class="client-identity"><span class="eyebrow">ID · ${esc(client.code || '—')}</span><h2>${esc(client.name)}</h2></div>
      <button type="button" class="ghost-action" data-close-client>Закрыть ×</button>
    </div>
    ${branchSwitch}
    <form class="client-edit" data-client-form>
      <div class="form-fields">
        <label class="field">Имя *<input name="name" maxlength="120" required value="${esc(client.name)}"></label>
        <label class="field">Телефон *<input name="phone" type="tel" minlength="5" maxlength="32" required value="${esc(client.phone)}"></label>
        <label class="field full">Примечание<textarea name="note" maxlength="2000" placeholder="Например: предпочитает дешёвые китайские шины, Ford Focus 2 205/55/16">${esc(client.note || '')}</textarea></label>
      </div>
      <p class="notice">ID клиента пересчитывается автоматически при изменении имени или телефона.</p>
      <p class="form-error" role="alert" hidden></p>
      <div class="form-actions"><button type="submit" class="primary-action">Сохранить</button></div>
    </form>
    ${clientFactsMarkup(orders)}
    ${clientHistoryMarkup(orders)}
    <div class="form-actions"><button type="button" class="primary-action" data-new-order>+ Новый заказ</button></div>
  </div>`;
}

function renderClientCard(dialog, client, orders, revision, clients) {
  dialog.innerHTML = clientCardMarkup(client, orders);
  const form = dialog.querySelector('[data-client-form]');
  const identityName = dialog.querySelector('.client-identity h2');
  form.oninput = () => { identityName.textContent = form.elements.name.value.trim() || client.name; };
  form.onsubmit = async event => {
    event.preventDefault();
    const box = form.querySelector('.form-error');
    box.hidden = true;
    try {
      const updated = await api('/clients/' + client.id, {method:'PUT', body: JSON.stringify(readClient(new FormData(form)))});
      const shared = (clients || []).find(item => item.id === client.id);
      if (shared) Object.assign(shared, updated);
      if (typeof window.onClientsUpdated === 'function') window.onClientsUpdated();
      message('Клиент обновлён.', 'success');
      renderClientCard(dialog, updated, orders, revision, clients);
    } catch (error) {
      box.textContent = error.message;
      box.hidden = false;
      message(error.message);
    }
  };
  dialog.querySelector('[data-close-client]').onclick = () => dialog.close();
  for (const branchButton of dialog.querySelectorAll('[data-set-branch]')) {
    branchButton.onclick = async () => {
      const branchId = Number(branchButton.dataset.setBranch);
      if (branchId === client.branch_id) return;
      try {
        const updated = await api('/clients/' + client.id + '?branch_id=' + branchId,
          {method:'PUT', body: JSON.stringify({name: client.name, phone: client.phone, note: client.note})});
        const shared = (clients || []).find(item => item.id === client.id);
        if (shared) Object.assign(shared, updated);
        if (typeof window.onClientsUpdated === 'function') window.onClientsUpdated();
        message(`Филиал клиента изменён на «${branchLabel(updated.branch_id)}».`, 'success');
        renderClientCard(dialog, updated, orders, revision, clients);
      } catch (error) {
        message(error.message);
      }
    };
  }
  dialog.querySelector('[data-new-order]').onclick = () => {
    dialog.close();
    orderForm(null, clients, revision, null, client.id);
  };
  bindClientHistory(dialog, orders, revision, clients);
}

function bindClientHistory(dialog, orders, revision, clients) {
  for (const row of dialog.querySelectorAll('[data-order-row]')) {
    row.onclick = () => {
      const order = (orders || []).find(item => item.id === Number(row.dataset.orderRow));
      if (!order) return;
      dialog.close();
      orderForm(null, clients, revision, order);
    };
  }
}

let clientCardRequest = 0;
async function showClientCard(client, revision, clients = null) {
  if (!client) return;
  const request = ++clientCardRequest;
  for (const dialog of document.querySelectorAll('dialog.client-dialog')) dialog.remove();
  const dialog = document.createElement('dialog');
  dialog.className = 'client-dialog';
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => { if (request === clientCardRequest) ++clientCardRequest; dialog.remove(); });
  document.body.append(dialog);
  renderClientCard(dialog, client, null, revision, clients);
  dialog.showModal();
  let orders = null;
  try {
    orders = (await api('/orders?client_id=' + client.id)).filter(order => String(order.client_id) === String(client.id));
  } catch (_) {
    orders = null;
  }
  if (request !== clientCardRequest || !dialog.isConnected) return;
  if (orders === null) {
    const history = dialog.querySelector('.client-history');
    if (history) history.innerHTML = '<h3>История заказов</h3><p class="notice">Не удалось загрузить историю заказов.</p>';
    return;
  }
  dialog.querySelector('.client-facts').outerHTML = clientFactsMarkup(orders);
  dialog.querySelector('.client-history').outerHTML = clientHistoryMarkup(orders);
  bindClientHistory(dialog, orders, revision, clients);
}

async function clientsView(revision) {
  try {
    const [clients, orders] = await Promise.all([api('/clients'), api('/orders')]);
    if (revision !== workspaceRevision) return;
    const counts = orders.reduce((map, order) => { map[order.client_id] = (map[order.client_id] || 0) + 1; return map; }, {});
    employeeContent.innerHTML = `<div class="section-heading workspace-heading"><h1>Клиенты</h1>
        <button type="button" class="primary-action" id="newClient">+ Клиент</button></div>
      <p class="notice client-base-note">База клиентов общая для обоих филиалов.</p>
      <label class="field client-search">Поиск<input id="clientSearch" type="search" placeholder="Имя, телефон или ID" autocomplete="off"></label>
      <div id="formHost"></div><div class="client-card-grid" id="clientGrid"><p class="empty-state">Клиенты не найдены.</p></div>`;
    const grid = employeeContent.querySelector('#clientGrid');
    const search = employeeContent.querySelector('#clientSearch');
    function render() {
      const term = search.value.trim().toLowerCase();
      const visible = clients.filter(client => !term || [client.name, client.phone, client.code, client.note]
        .some(value => String(value || '').toLowerCase().includes(term)));
      grid.innerHTML = visible.length
        ? visible.map(client => clientTile(client, counts[client.id] || 0)).join('')
        : '<p class="empty-state">Клиенты не найдены.</p>';
    }
    search.oninput = render;
    window.onClientsUpdated = render;
    render();
    employeeContent.querySelector('#newClient').onclick = () => clientForm(revision);
    grid.onclick = event => {
      const remove = event.target.closest('[data-delete-client]');
      if (remove) {
        const client = clients.find(item => item.id === Number(remove.dataset.deleteClient));
        if (client && confirm(`Удалить клиента «${client.name}» из базы?`)) {
          api('/clients/' + client.id, {method:'DELETE'})
            .then(() => {
              const index = clients.findIndex(item => item.id === client.id);
              if (index >= 0) clients.splice(index, 1);
              message('Клиент удалён из базы.', 'success');
              render();
            })
            .catch(error => message(error.message));
        }
        return;
      }
      const ordersButton = event.target.closest('[data-client-orders]');
      if (ordersButton) {
        showClientOrders(clients.find(client => client.id === Number(ordersButton.dataset.clientOrders)), revision, clients);
        return;
      }
      const editButton = event.target.closest('[data-edit-client]');
      if (editButton) {
        showClientCard(clients.find(client => client.id === Number(editButton.dataset.editClient)), revision, clients);
        return;
      }
      const button = event.target.closest('[data-client-card]');
      const tile = event.target.closest('[data-client-tile]');
      if (button || (tile && !event.target.closest('a, button, input, select, textarea, label'))) {
        const clientId = Number(button ? button.dataset.clientCard : tile.dataset.clientTile);
        showClientCard(clients.find(client => client.id === clientId), revision, clients);
      }
    };
  } catch (error) {
    workspaceError(error, revision);
  }
}

function clientTile(client, orderCount) {
  return `<article class="client-tile" data-client-tile="${client.id}">
    <header class="client-tile-top">
      <span class="client-tile-id">ID клиента: <b>${esc(client.code || '—')}</b></span>
      <button type="button" class="client-tile-count" data-client-orders="${client.id}" aria-label="Заказы клиента ${esc(client.code || client.name)}">Заказов: <b>${orderCount}</b></button>
    </header>
    <h3 class="client-tile-name">${esc(client.name)}</h3>
    <a class="client-tile-phone" href="tel:${esc(String(client.phone).replace(/[^\d+]/g, ''))}">${esc(client.phone)}</a>
    <p class="client-tile-note">${esc(client.note || 'Примечания пока нет')}${isAdmin() && branchLabel(client.branch_id) ? `<span class="branch-tag">${esc(branchLabel(client.branch_id))}</span>` : ''}</p>
    <div class="client-tile-actions">
      <button type="button" class="ghost-action client-tile-edit" data-edit-client="${client.id}" aria-label="Изменить клиента ${esc(client.code || client.name)}">Изменить</button>
      <button type="button" class="ghost-action danger-action client-tile-delete" data-delete-client="${client.id}" aria-label="Удалить клиента ${esc(client.code || client.name)}">Удалить</button>
    </div>
  </article>`;
}

async function showClientOrders(client, revision, clients = null) {
  if (!client) return;
  const request = ++clientCardRequest;
  for (const dialog of document.querySelectorAll('dialog.client-dialog')) dialog.remove();
  const dialog = document.createElement('dialog');
  dialog.className = 'client-dialog';
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => { if (request === clientCardRequest) ++clientCardRequest; dialog.remove(); });
  document.body.append(dialog);
  dialog.innerHTML = `<div class="client-card client-orders-card">
    <div class="client-card-heading">
      <div class="client-identity"><span class="eyebrow">ID · ${esc(client.code || '—')}</span><h2>Заказы · ${esc(client.name)}</h2></div>
      <button type="button" class="ghost-action" data-close-client>Закрыть ×</button>
    </div>
    ${clientHistoryMarkup(null)}
  </div>`;
  dialog.querySelector('[data-close-client]').onclick = () => dialog.close();
  dialog.showModal();
  let orders = null;
  try {
    orders = (await api('/orders?client_id=' + client.id)).filter(order => String(order.client_id) === String(client.id));
  } catch (_) {
    orders = null;
  }
  if (request !== clientCardRequest || !dialog.isConnected) return;
  if (orders === null) {
    dialog.querySelector('.client-history').innerHTML = '<h3>История заказов</h3><p class="notice">Не удалось загрузить заказы.</p>';
    return;
  }
  dialog.querySelector('.client-history').outerHTML = clientHistoryMarkup(orders);
  bindClientHistory(dialog, orders, revision, clients);
}

async function storageView(revision) {
  try {
    const [clients, records] = await Promise.all([api('/clients'), api('/tire-storage')]);
    if (revision !== workspaceRevision) return;
    const clientById = Object.fromEntries(clients.map(client => [client.id, client]));
    employeeContent.innerHTML = `<div class="section-heading workspace-heading"><h1>Хранение шин</h1>
        <button type="button" class="primary-action" id="newStorage">+ Запись</button></div>
      <div class="catalog-sources order-status-tabs" role="group" aria-label="Статус хранения">
        <button type="button" data-storage-filter="" aria-pressed="${storageStatusFilter === ''}">Все <span class="tab-count">${records.length}</span></button>
        ${Object.entries(storageStatus).map(([value, label]) => `<button type="button" data-storage-filter="${value}" aria-pressed="${storageStatusFilter === value}">${label} <span class="tab-count">${records.filter(record => record.status === value).length}</span></button>`).join('')}
      </div>
      <label class="field client-search">Поиск<input id="storageSearch" type="search" placeholder="Клиент, авто или комплект" autocomplete="off"></label>
      <div id="formHost"></div><div class="workspace-table" id="storageTable"></div>`;
    const table = employeeContent.querySelector('#storageTable');
    const search = employeeContent.querySelector('#storageSearch');
    function clientLabel(record) {
      const client = clientById[record.client_id];
      return client ? (client.code || client.name) : '—';
    }
    function render() {
      const term = search.value.trim().toLowerCase();
      const visible = records.filter(record => {
        if (storageStatusFilter && record.status !== storageStatusFilter) return false;
        if (!term) return true;
        const client = clientById[record.client_id];
        return [record.car, record.tire_set, record.note, client?.name, client?.code, client?.phone]
          .some(value => String(value || '').toLowerCase().includes(term));
      });
      table.innerHTML = visible.length
        ? `<table class="data-table"><thead><tr><th>ID</th><th>Клиент</th><th>Авто</th><th>Комплект</th><th>Кол-во</th><th>Оплата</th><th>Принято</th><th>Выдано</th><th>Статус</th><th></th></tr></thead><tbody>${visible.map(record => `<tr>
            <td>${record.id}</td>
            <td><button type="button" class="client-link" data-storage-client="${record.client_id}" aria-label="Открыть клиента">${esc(clientLabel(record))}</button></td>
            <td>${esc(record.car)}</td>
            <td>${esc(record.tire_set)}</td>
            <td>${record.quantity}</td>
            <td>${Number(record.fee) ? `${Number(record.fee).toLocaleString('ru-RU')} ₽` : '—'}</td>
            <td>${dateLabel(record.accepted_at)}</td>
            <td>${record.issued_at ? dateLabel(record.issued_at) : '—'}</td>
            <td><span class="storage-status storage-status-${record.status}">${storageStatus[record.status] || record.status}</span></td>
            <td class="storage-actions">
              <button type="button" class="ghost-action" data-storage-print="${record.id}">Печать</button>
              <button type="button" class="ghost-action" data-storage-toggle="${record.id}">${record.status === 'stored' ? 'Выдать' : 'Вернуть'}</button>
              <button type="button" class="ghost-action" data-storage-edit="${record.id}" aria-label="Изменить запись">✎</button>
              <button type="button" class="ghost-action" data-storage-delete="${record.id}" aria-label="Удалить запись">×</button>
            </td></tr>`).join('')}</tbody></table>`
        : '<p class="empty-state">Записей о хранении нет.</p>';
    }
    search.oninput = render;
    render();
    employeeContent.querySelectorAll('[data-storage-filter]').forEach(button => {
      button.onclick = () => {
        storageStatusFilter = button.dataset.storageFilter;
        employeeContent.querySelectorAll('[data-storage-filter]').forEach(item =>
          item.setAttribute('aria-pressed', String(item.dataset.storageFilter === storageStatusFilter)));
        render();
      };
    });
    employeeContent.querySelector('#newStorage').onclick = () => storageForm(revision, null, clients);
    table.onclick = async event => {
      const clientButton = event.target.closest('[data-storage-client]');
      if (clientButton) {
        const client = clients.find(item => item.id === Number(clientButton.dataset.storageClient));
        if (client) showClientCard(client, revision, clients);
        return;
      }
      const printButton = event.target.closest('[data-storage-print]');
      if (printButton) {
        const record = records.find(item => item.id === Number(printButton.dataset.storagePrint));
        storagePrint(record, clientById[record.client_id]);
        return;
      }
      const editButton = event.target.closest('[data-storage-edit]');
      if (editButton) {
        storageForm(revision, records.find(record => record.id === Number(editButton.dataset.storageEdit)), clients);
        return;
      }
      const toggleButton = event.target.closest('[data-storage-toggle]');
      if (toggleButton) {
        const record = records.find(item => item.id === Number(toggleButton.dataset.storageToggle));
        try {
          await api(`/tire-storage/${record.id}/status`, {method:'PATCH', body:JSON.stringify({status: record.status === 'stored' ? 'returned' : 'stored'})});
          message(record.status === 'stored' ? 'Комплект выдан клиенту.' : 'Комплект снова на хранении.', 'success');
        } catch (error) { message(error.message); }
        workspace();
        return;
      }
      const deleteButton = event.target.closest('[data-storage-delete]');
      if (deleteButton && confirm('Удалить запись о хранении?')) {
        try {
          await api(`/tire-storage/${deleteButton.dataset.storageDelete}`, {method:'DELETE'});
          message('Запись удалена.', 'success');
        } catch (error) { message(error.message); }
        workspace();
      }
    };
  } catch (error) {
    workspaceError(error, revision);
  }
}

// Дата по местному времени в формате ISO (ГГГГ-ММ-ДД) — для автоподстановки «сегодня».
const localIsoDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const STORAGE_PHOTO_MAX_COUNT = 12;
const STORAGE_PHOTO_MAX_BYTES = 10 * 1024 * 1024;

function setupStoragePhotos(form, record) {
  const host = form.querySelector('[data-storage-photos]');
  const input = form.querySelector('[name=storage_photos]');
  const status = form.querySelector('[data-storage-photo-status]');
  const pending = [];
  const objectUrls = new Set();
  let existingCount = 0;

  const objectUrl = blob => {
    const url = URL.createObjectURL(blob);
    objectUrls.add(url);
    return url;
  };
  const cleanup = () => {
    for (const url of objectUrls) URL.revokeObjectURL(url);
    objectUrls.clear();
  };
  const updateStatus = () => {
    const total = existingCount + pending.length;
    status.textContent = total
      ? `Фотографий: ${total}${pending.length ? `, выбрано для загрузки: ${pending.length}` : ''}.`
      : 'Можно выбрать несколько JPG, PNG или WebP до 10 МБ каждое.';
  };
  const openPhoto = img => {
    if (!img.src) return;
    const version = ++photoVersion;
    photoTitle.textContent = img.alt;
    photoFull.alt = img.alt;
    photoFull.src = img.src;
    photoStage.style.removeProperty('--view-width');
    photoStage.style.removeProperty('--photo-ratio');
    photoStage.classList.remove('cover-supplier-mark');
    photoDialog.showModal();
    img.decode().then(() => {
      if (version !== photoVersion || !photoDialog.open) return;
      photoStage.style.setProperty('--view-width', `${img.naturalWidth}px`);
      photoStage.style.setProperty('--photo-ratio', img.naturalWidth / img.naturalHeight);
    }).catch(() => {});
  };
  const existingCard = photo => {
    const card = document.createElement('figure');
    card.className = 'storage-photo';
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'storage-photo-open';
    const img = document.createElement('img');
    img.alt = photo.original_name;
    img.loading = 'lazy';
    open.append(img);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'storage-photo-remove';
    remove.textContent = '×';
    remove.title = 'Удалить фотографию';
    remove.setAttribute('aria-label', `Удалить ${photo.original_name}`);
    const caption = document.createElement('figcaption');
    caption.textContent = photo.original_name;
    card.append(open, remove, caption);
    open.onclick = () => openPhoto(img);
    remove.onclick = async () => {
      if (!confirm(`Удалить фотографию «${photo.original_name}»?`)) return;
      remove.disabled = true;
      try {
        await api(`/tire-storage/${record.id}/photos/${photo.id}`, {method:'DELETE'});
        card.remove();
        if (card.dataset.objectUrl) {
          URL.revokeObjectURL(card.dataset.objectUrl);
          objectUrls.delete(card.dataset.objectUrl);
        }
        existingCount = Math.max(0, existingCount - 1);
        updateStatus();
      } catch (error) {
        message(error.message);
        remove.disabled = false;
      }
    };
    apiBlob(`/tire-storage/${record.id}/photos/${photo.id}/file`).then(blob => {
      if (!card.isConnected) return;
      const url = objectUrl(blob);
      card.dataset.objectUrl = url;
      img.src = url;
    }).catch(() => {
      img.alt = 'Не удалось загрузить фото';
      card.classList.add('storage-photo-error');
    });
    return card;
  };
  const pendingCard = file => {
    const card = document.createElement('figure');
    card.className = 'storage-photo storage-photo-pending';
    card.dataset.pendingPhoto = 'true';
    const img = document.createElement('img');
    img.alt = file.name;
    const url = objectUrl(file);
    img.src = url;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'storage-photo-remove';
    remove.textContent = '×';
    remove.title = 'Убрать из выбранных';
    remove.setAttribute('aria-label', `Убрать ${file.name}`);
    const caption = document.createElement('figcaption');
    caption.textContent = file.name;
    card.append(img, remove, caption);
    remove.onclick = () => {
      const index = pending.indexOf(file);
      if (index >= 0) pending.splice(index, 1);
      URL.revokeObjectURL(url);
      objectUrls.delete(url);
      card.remove();
      updateStatus();
    };
    return card;
  };
  const renderPending = () => {
    host.querySelectorAll('[data-pending-photo]').forEach(card => card.remove());
    for (const file of pending) host.append(pendingCard(file));
    updateStatus();
  };
  input.onchange = () => {
    const files = [...input.files];
    input.value = '';
    if (!files.length) return;
    const invalid = files.find(file => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > STORAGE_PHOTO_MAX_BYTES);
    if (invalid) {
      message('Выберите фотографии JPG, PNG или WebP размером до 10 МБ.');
      return;
    }
    const available = Math.max(0, STORAGE_PHOTO_MAX_COUNT - existingCount - pending.length);
    if (files.length > available) message(`К одной записи можно прикрепить не более ${STORAGE_PHOTO_MAX_COUNT} фотографий.`);
    pending.push(...files.slice(0, available));
    renderPending();
  };

  if (record) {
    host.innerHTML = '<p class="empty-state">Загрузка фотографий…</p>';
    api(`/tire-storage/${record.id}/photos`).then(photos => {
      if (!host.isConnected) return;
      host.replaceChildren();
      existingCount = photos.length;
      const available = Math.max(0, STORAGE_PHOTO_MAX_COUNT - existingCount);
      if (pending.length > available) pending.splice(available);
      if (!photos.length) host.innerHTML = '<p class="empty-state">Фотографий пока нет.</p>';
      for (const photo of photos) host.append(existingCard(photo));
      renderPending();
    }).catch(error => {
      if (!host.isConnected) return;
      host.innerHTML = `<p class="empty-state">${esc(error.message)}</p>`;
      updateStatus();
    });
  } else {
    host.innerHTML = '<p class="empty-state">Фотографии появятся после сохранения записи.</p>';
    updateStatus();
  }

  return {
    hasPending: () => pending.length > 0,
    uploadPending: async recordId => {
      for (const file of [...pending]) {
        const body = new FormData();
        body.append('file', file);
        await api(`/tire-storage/${recordId}/photos`, {method:'POST', body});
        const index = pending.indexOf(file);
        if (index >= 0) pending.splice(index, 1);
      }
    },
    cleanup
  };
}

function storageForm(revision, record, clients) {
  const host = employeeContent.querySelector('#formHost');
  const clientOptions = clients.map(client =>
    `<option value="${client.id}" ${record?.client_id === client.id ? 'selected' : ''}>${esc(client.code || client.name)} · ${esc(client.phone)}</option>`).join('');
  const today = localIsoDate();
  const contractDateValue = record?.contract_date || today;
  const actDateValue = record?.act_date || contractDateValue;
  const periodFromValue = record?.period_from || contractDateValue;
  const termHintText = record?.period_to
    ? `Дата окончания: ${String(record.period_to).split('-').reverse().join('.')}`
    : 'Выберите срок — дата окончания подставится в документы автоматически.';
  host.innerHTML = `<form class="modal" id="storageForm"><h2>${record ? `Запись №${record.id}` : 'Новая запись хранения'}</h2>
    <div class="form-fields">
      <div class="field full client-picker">
        <span class="field-label">Клиент *</span>
        <div class="segmented" role="group" aria-label="Клиент">
          <button type="button" data-client-mode="existing" aria-pressed="true">Из списка</button>
          <button type="button" data-client-mode="new" aria-pressed="false">Новый клиент</button>
        </div>
        <div class="client-existing" data-client-existing>
          <select name="client_id" aria-label="Клиент"><option value="">Выберите клиента</option>${clientOptions}</select>
        </div>
        <fieldset class="form-fields client-fields" data-client-new hidden disabled><legend>Новый клиент</legend>
          <label class="field">ФИО и телефон *<input name="new_client" maxlength="180" placeholder="Например: Иванов Иван Иванович, +7 912 345-67-89"></label>
        </fieldset>
      </div>
      <label class="field full">Авто *<input name="car" maxlength="160" required value="${esc(record?.car ?? '')}" placeholder="Например: Ford Focus 2, А123ВС26"></label>
      <label class="field full">Размер *<input name="tire_set" maxlength="300" required value="${esc(record?.tire_set ?? '')}" placeholder="Например: 205/55 R16"></label>
      <label class="field">Бренд шин *<input name="tire_brand" maxlength="120" required value="${esc(record?.tire_brand ?? '')}" placeholder="Например: Nokian"></label>
      <label class="field">Год выпуска *<input name="prod_year" type="number" min="1950" max="2100" required value="${esc(record?.prod_year ?? '')}" placeholder="20**"></label>
      <label class="field">Сезонность<input name="season" maxlength="64" value="${esc(record?.season ?? '')}" placeholder="Например: зимние, шипованные"></label>
      <label class="field">Кол-во, шт *<input name="quantity" type="number" min="1" max="999" required value="${esc(record?.quantity ?? 4)}"></label>
      <label class="field">Оплата, ₽<input name="fee" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(record?.fee ?? '')}"></label>
      <fieldset class="field full status-field"><legend>Состояние</legend><div class="segmented">
        <label class="tire-season-choice"><input type="radio" name="condition" value="new" ${(record?.condition || 'used') === 'new' ? 'checked' : ''}><span>Новые</span></label>
        <label class="tire-season-choice"><input type="radio" name="condition" value="used" ${record?.condition === 'used' || !record ? 'checked' : ''}><span>Б.У.</span></label>
      </div></fieldset>
      <label class="field">Остаток протектора, мм<input name="tread_mm" type="number" inputmode="decimal" min="0" max="25" step="0.1" value="${esc(record?.tread_mm ?? '')}"></label>
      <label class="field">Колпачки<input name="caps" maxlength="120" value="${esc(record?.caps ?? '')}" placeholder="Например: есть, 4 шт"></label>
      <label class="field">Датчики давления<input name="sensors" maxlength="120" value="${esc(record?.sensors ?? '')}" placeholder="Например: есть"></label>
      <label class="field full">Повреждения дисков<input name="disk_damage" maxlength="200" value="${esc(record?.disk_damage ?? '')}" placeholder="Пусто — если не обнаружены"></label>
      <label class="field full">Повреждения шин<input name="tire_damage" maxlength="200" value="${esc(record?.tire_damage ?? '')}" placeholder="Пусто — если не обнаружены"></label>
      <fieldset class="field full status-field"><legend>Документы</legend>
        <div class="form-fields">
          <label class="field">№ договора<input name="contract_no" maxlength="40" value="${esc(record?.contract_no ?? '')}"></label>
          <label class="field">Дата договора (сегодня)<input name="contract_date" type="date" value="${esc(contractDateValue)}" readonly data-auto-date></label>
          <label class="field">№ акта<input name="act_no" maxlength="40" value="${esc(record?.act_no ?? record?.contract_no ?? '')}"></label>
          <label class="field">Дата акта (сегодня)<input name="act_date" type="date" value="${esc(actDateValue)}" readonly data-auto-date></label>
          <label class="field">Хранение с (сегодня)<input name="period_from" type="date" value="${esc(periodFromValue)}" readonly data-auto-date></label>
          <div class="field full storage-term-field">
            <span class="field-label">Срок хранения *</span>
            <div class="segmented storage-term" role="group" aria-label="Срок хранения">
              <button type="button" data-storage-term="3" aria-pressed="false">+3 месяца</button>
              <button type="button" data-storage-term="5" aria-pressed="false">+5 месяцев</button>
              <button type="button" data-storage-term="7" aria-pressed="false">+7 месяцев</button>
            </div>
            <p class="field-hint" data-storage-term-hint>${esc(termHintText)}</p>
            <input type="hidden" name="period_to" value="${esc(record?.period_to ?? '')}">
          </div>
        </div>
      </fieldset>
      <label class="field full">Примечание<textarea name="note" maxlength="2000" placeholder="Например: место А-12, колпаки в пакете сверху">${esc(record?.note ?? '')}</textarea></label>
    </div>
    <fieldset class="field full storage-photos-field">
      <legend>Фотографии</legend>
      <p class="field-hint">Только для сотрудников. В договор и акт не добавляются.</p>
      <div class="storage-photos" data-storage-photos></div>
      <input type="file" name="storage_photos" accept="image/jpeg,image/png,image/webp" multiple>
      <p class="field-hint" data-storage-photo-status>Можно выбрать несколько JPG, PNG или WebP до 10 МБ каждое.</p>
    </fieldset>
    <p class="form-error" role="alert" hidden></p>
    <div class="form-actions"><button type="button" class="ghost-action" data-close-storage>Отмена</button>
      <button type="submit" class="primary-action">${record ? 'Сохранить изменения' : 'Принять на хранение'}</button>
      ${record ? '<button type="button" class="primary-action" data-print-storage>Печать документов</button>' : ''}</div></form>`;
  const form = host.querySelector('#storageForm');
  const photos = setupStoragePhotos(form, record);
  form.querySelector('[data-close-storage]').onclick = () => { photos.cleanup(); host.replaceChildren(); };
  form.querySelectorAll('[data-client-mode]').forEach(button => {
    button.onclick = () => {
      form.querySelectorAll('[data-client-mode]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      const isNew = button.dataset.clientMode === 'new';
      form.querySelector('[data-client-existing]').hidden = isNew;
      const fresh = form.querySelector('[data-client-new]');
      fresh.hidden = !isNew;
      fresh.disabled = !isNew;
      form.querySelector('[name=client_id]').required = !isNew;
      form.querySelector('[name=new_client]').required = isNew;
    };
  });
  const printButton = form.querySelector('[data-print-storage]');
  if (printButton) printButton.onclick = () => storagePrint(record, clients.find(item => item.id === record.client_id));
  const periodFromInput = form.querySelector('[name=period_from]');
  const periodToInput = form.querySelector('[name=period_to]');
  const termHint = form.querySelector('[data-storage-term-hint]');
  const addMonthsIso = (iso, months) => {
    const [year, month, day] = iso.split('-').map(Number);
    const anchor = new Date(year, month - 1 + months, 1);
    const lastDay = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate();
    anchor.setDate(Math.min(day, lastDay));
    return `${anchor.getFullYear()}-${String(anchor.getMonth() + 1).padStart(2, '0')}-${String(anchor.getDate()).padStart(2, '0')}`;
  };
  form.querySelectorAll('[data-storage-term]').forEach(button => {
    button.onclick = () => {
      form.querySelectorAll('[data-storage-term]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      const from = periodFromInput.value || localIsoDate();
      const until = addMonthsIso(from, Number(button.dataset.storageTerm));
      periodToInput.value = until;
      termHint.textContent = `Дата окончания: ${until.split('-').reverse().join('.')}`;
    };
  });
  form.onsubmit = async event => {
    event.preventDefault();
    const values = new FormData(form);
    let clientId = Number(values.get('client_id')) || null;
    if (!form.querySelector('[data-client-new]').disabled) {
      const fresh = String(values.get('new_client') || '').trim();
      const match = fresh.match(/^(.*?)[,;\s]*((?:\+?\d[\d\s\-()]{8,}\d)|\d{5,})\s*$/);
      if (!match) { message('Укажите ФИО и телефон нового клиента.'); return; }
      try {
        const created = await api('/clients', {method:'POST', body:JSON.stringify({name: match[1].trim(), phone: match[2]})});
        clientId = created.id;
      } catch (error) { message(error.message); return; }
    }
    if (!clientId) { message('Выберите клиента.'); return; }
    if (!values.get('period_to')) { message('Выберите срок хранения: +3, +5 или +7 месяцев.'); return; }
    const blank = name => { const value = values.get(name); return value === null ? null : String(value).trim() || null; };
    const payload = {client_id: clientId, car: values.get('car').trim(), tire_set: values.get('tire_set').trim(),
      quantity: Number(values.get('quantity')), fee: Number(values.get('fee') || 0), status: record?.status || 'stored',
      note: blank('note'), tire_brand: blank('tire_brand'), prod_year: values.get('prod_year') ? Number(values.get('prod_year')) : null,
      season: blank('season'), condition: values.get('condition'), tread_mm: values.get('tread_mm') ? Number(values.get('tread_mm')) : null,
      caps: blank('caps'), sensors: blank('sensors'), disk_damage: blank('disk_damage'), tire_damage: blank('tire_damage'),
      contract_no: blank('contract_no'), act_no: blank('act_no'),
      contract_date: blank('contract_date'), act_date: blank('act_date'),
      period_from: blank('period_from'), period_to: blank('period_to')};
    if (form.dataset.saving) return;
    form.dataset.saving = 'true';
    const submit = form.querySelector('[type="submit"]');
    const errorBox = form.querySelector('.form-error');
    submit.disabled = true;
    errorBox.hidden = true;
    let photoError = null;
    try {
      const saved = await api(record ? `/tire-storage/${record.id}` : '/tire-storage', {method:record ? 'PUT' : 'POST', body:JSON.stringify(payload)});
      if (photos.hasPending()) {
        try { await photos.uploadPending(saved.id); }
        catch (error) { photoError = error; }
      }
      photos.cleanup();
      if (revision === workspaceRevision) workspace();
      if (photoError) message(`Запись сохранена. Не удалось загрузить фотографии: ${photoError.message}`);
      else message(record ? 'Изменения сохранены.' : 'Комплект принят на хранение.', 'success');
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
    } finally {
      delete form.dataset.saving;
      submit.disabled = false;
    }
  };
}

const storageMonths = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];

function storageDocDate(value, placeholder) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return placeholder;
  return `«${String(date.getDate()).padStart(2, '0')}» ${storageMonths[date.getMonth()]} ${date.getFullYear()} г.`;
}

function ruAmountWords(value) {
  const n = Math.floor(Number(value) || 0);
  const male = ['один','два','три','четыре','пять','шесть','семь','восемь','девять','десять','одиннадцать','двенадцать','тринадцать','четырнадцать','пятнадцать','шестнадцать','семнадцать','восемнадцать','девятнадцать'];
  const female = ['одна','две','три','четыре','пять','шесть','семь','восемь','девять'];
  const tens = ['','','двадцать','тридцать','сорок','пятьдесят','шестьдесят','семьдесят','восемьдесят','девяносто'];
  const hundreds = ['','сто','двести','триста','четыреста','пятьсот','шестьсот','семьсот','восемьсот','девятьсот'];
  function triplet(num, forms) {
    const parts = [];
    const h = Math.floor(num / 100), rest = num % 100;
    if (h) parts.push(hundreds[h]);
    if (rest >= 20) {
      parts.push(tens[Math.floor(rest / 10)]);
      if (rest % 10) parts.push(forms[rest % 10 - 1]);
    } else if (rest) parts.push(forms[rest - 1]);
    return parts.join(' ');
  }
  const plural = (count, forms) => {
    const mod10 = count % 10, mod100 = count % 100;
    return forms[(mod10 === 1 && mod100 !== 11) ? 0 : (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) ? 1 : 2];
  };
  if (n === 0) return 'ноль рублей';
  const rubles = Math.floor(n);
  const millions = Math.floor(rubles / 1000000);
  const thousands = Math.floor((rubles % 1000000) / 1000);
  const rest = rubles % 1000;
  const words = [];
  if (millions) words.push(triplet(millions, male), plural(millions, ['миллион','миллиона','миллионов']));
  if (thousands) words.push(triplet(thousands, female), plural(thousands, ['тысяча','тысячи','тысяч']));
  if (rest || !words.length) words.push(triplet(rest, male), plural(rest, ['рубль','рубля','рублей']));
  return words.join(' ');
}

function storageDocWindow(title, subtitle, docsHtml) {
  for (const existing of document.querySelectorAll('dialog.print-dialog')) { existing.close(); existing.remove(); }
  const dialog = document.createElement('dialog');
  dialog.className = 'print-dialog';
  dialog.setAttribute('aria-labelledby', 'printTitle');
  dialog.innerHTML = `<div class="print-toolbar">
    <div><h2 id="printTitle">${esc(title)}</h2><p>${esc(subtitle)}</p></div>
    <div class="print-toolbar-actions"><button type="button" class="ghost-action" data-close-print>Закрыть</button>
      <button type="button" class="primary-action" data-print-document>Печать / PDF</button></div>
  </div>
  <form class="print-form" data-print-form>${docsHtml}</form>`;
  document.body.append(dialog);
  const form = dialog.querySelector('[data-print-form]');
  form.onsubmit = event => event.preventDefault();
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => dialog.remove());
  dialog.querySelector('[data-close-print]').onclick = () => dialog.close();
  dialog.querySelector('[data-print-document]').onclick = () => window.print();
  dialog.showModal();
  dialog.scrollTop = 0;
  dialog.querySelector('[data-close-print]').focus({preventScroll:true});
}

function storagePrint(record, client) {
  if (!record) return;
  const fio = client?.name || '***';
  const phone = client?.phone || '***';
  const full = `${fio}, тел. ${phone}`;
  const dash = '—';
  const condition = record.condition === 'new' ? 'НОВЫЕ' : 'Б.У.';
  const contractNo = record.contract_no || '***';
  const actNo = record.act_no || record.contract_no || '***';
  const contractDate = storageDocDate(record.contract_date, '«**» *** 20** г.');
  const actDate = storageDocDate(record.act_date, '«**» *** 20** г.');
  const periodFrom = storageDocDate(record.period_from, '«**» *** 20** г.');
  const periodTo = storageDocDate(record.period_to, '«**» *** 20** г.');
  const fee = Number(record.fee) || 0;
  const pf = (value, placeholder, width) => `<input class="pf" value="${esc(value ?? placeholder)}" size="${width || Math.max(8, String(value ?? placeholder).length + 2)}">`;
  const contractHtml = `<article class="storage-doc storage-doc-contract">
    <h1>Договор сезонного хранения автомобильных шин</h1>
    <p style="text-align:center">№ ${pf(contractNo, '', 5)}&nbsp;&nbsp;от ${pf(contractDate, '', 16)}</p>
    <p>ИП Алгачян А.В., именуемый в дальнейшем "Хранитель", в лице Алгачян Армена Владимировича, действующего на основании ОГРНИП 304263531600581, ИНН 263600358206, и</p>
    <p style="text-align:center"><span class="pf storage-doc-contract-client" contenteditable="plaintext-only" role="textbox" aria-label="Поклажедатель и телефон" spellcheck="false">${esc(full)}</span><br><small>(Фамилия Имя Отчество, контактный номер телефона)</small></p>
    <p>именуемый в дальнейшем "Поклажедатель", с другой стороны, заключили настоящий договор (далее «Договор») о нижеследующем:</p>
    <p><b>1. Предмет договора.</b></p>
    <p>1.1. Предметом договора является неподлежащие лицензированию услуги по сезонному хранению автомобильных шин и/или дисков принадлежащие Поклажедателю (далее «Имущество») и переданные на хранение Хранителю, согласно Акту приема-передачи № ${pf(actNo, '', 5)} от ${pf(actDate, '', 16)}.</p>
    <p><b>2. Обязанности сторон.</b></p>
    <p>2.1. Хранитель обязуется хранить Имущество, переданное ему Поклажедателем, и возвратить указанное Имущество в сохранности, а также, оказать дополнительные услуги, Поклажедателю, связанные с хранением (состав и стоимость таких услуг определяются в Акте, приема-передачи к Договору).</p>
    <p>2.2. Хранитель обязан по требованию Поклажедателя возвратить принятое Имущество в течении 3-х суток с момента требования, заполнив после этого пункт «Выдан с хранения» в Акте приема-передачи.</p>
    <p>2.3. Хранитель обязан возвратить Поклажедателю то же Имущество, которое было передано на хранение.</p>
    <p>2.4. Хранитель обязуется принять для сохранности переданного ему Имущества меры, обязательность которых предусмотрена законом или нормами (противопожарными, санитарными, охранными).</p>
    <p>2.5. Хранитель обязуется без согласия Поклажедателя не использовать переданное ему Имущество, а равно не предоставлять возможность пользоваться им третьим лицам.</p>
    <p>2.6. По истечении срока хранения, обусловленного Договором, Поклажедатель обязан либо продлить Договор, либо в течение 3 дней забрать переданное на хранение Имущество. В случае, если Поклажедатель не забирает свое Имущество в установленный срок, он обязан оплатить весь срок дополнительного хранения согласно расценкам, установленным статье 3 Договора</p>
    <p>2.7. Поклажедатель обязан выплатить Хранителю вознаграждение за хранение в размере и на условиях, предусмотренные настоящим Договором.</p>
    <p><b>3. Сумма Договора и порядок расчётов.</b></p>
    <p>3.1. Вознаграждение за хранение по настоящему договору определяется на основании Акта приема-передачи к Договору, в котором указывается количество единиц подлежащих хранению и составляет:<br>
    - ${pf('175', '175', 5)} руб. за 1 единицу в месяц для дисков, шины (покрышки) с диском или без диска с размерами R13-R24;<br>
    Под единицей в целях настоящего Договора понимается 1 (одна) автомобильная шина (покрышка) и/или диск и/или колесо в сборе.</p>
    <p>3.2. Вознаграждение за хранение выплачивается Хранителю в момент сдачи имущества на хранение.</p>
    <p>3.3. В цену включена стоимость услуги по вывозу колес Поклажедателя на склад Хранителя и обратная доставка. Поклажедатель оставляет за собой право забрать свое Имущество самостоятельно по адресу: Ставропольский край, город Ставрополь, переулок Каховский 38</p>
    <p><b>4. Ответственность сторон и форс-мажор.</b></p>
    <p>4.1. Хранитель отвечает за утрату, недостачу или повреждение Имущества, если не докажет, что утрата, недостача или повреждение произошли вследствие непреодолимой силы.</p>
    <p>4.2. Убытки, причиненные Поклажедателю утратой, недостачей или повреждением Имущества, возмещаются Хранителю в размере остаточной стоимости Имущества с учетом его состояния на момент передачи, определяемой по соглашению сторон.</p>
    <p>4.3. Если изменение условий хранения необходимо для устранения опасности утраты или повреждения Имущества, Хранитель вправе изменить место хранения, не уведомляя Поклажедателя.</p>
    <p>4.4. Если по истечении срока хранения, Имущество не взято обратно Поклажедателем в течение 3 дней, он обязуется уплатить Хранителю неустойку в размере 10% от суммы вознаграждения согласно настоящего Договора за каждый просроченный день.</p>
    <p>4.5. При неисполнении Поклажедателем своей обязанности взять Имущество обратно, в том числе при его уклонении от получения автошин и дисков, Хранитель вправе, через 60 суток после завершения срока настоящего Договора, утилизировать автошины и диски Поклажедателя без уведомления Поклажедателя. Остаточная стоимость автошин Поклажедателю в этом случае не выплачивается.</p>
    <p>4.6. Сторона, не исполнившая или ненадлежащим образом исполнившая свои обязательства по Договору при выполнении его условий, несёт ответственность, если не докажет, что ненадлежащее исполнение обязательств оказалось невозможным вследствие непреодолимой силы (форс-мажор).</p>
    <p><b>5. Срок действия Договора.</b></p>
    <p>5.1. Настоящий Договор заключен сроком с ${pf(periodFrom, '', 16)} по ${pf(periodTo, '', 16)} и вступает в силу с момента заключения Договора.</p>
    <p><b>6. Иные положения.</b></p>
    <p>6.1. По всем вопросам, не предусмотренным настоящим Договором, стороны будут руководствоваться действующим законодательством Российской Федерации.</p>
    <p>6.2. В случае возникновения споров по настоящему Договору стороны примут все меры к разрешению их путём переговоров между собой. Если стороны не смогут прийти к согласию, не решат спор путём переговоров, то данный спор подлежат рассмотрению в судебных органах.</p>
    <p class="doc-sign">Поклажедатель: <span class="pf storage-doc-contract-client" contenteditable="plaintext-only" role="textbox" aria-label="Имя поклажедателя в договоре" spellcheck="false">${esc(fio)}</span><br>Хранитель: ИП Алгачян А.В.</p>
    <p><b>ПОДПИСИ СТОРОН:</b></p>
    <p>Поклажедатель: ${pf('', '', 8)} /(<span class="pf storage-doc-contract-client" contenteditable="plaintext-only" role="textbox" aria-label="Имя поклажедателя для подписи" spellcheck="false">${esc(fio)}</span>/&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Хранитель: ${pf('', '', 8)} /А.В. Алгачян</p></article>`;
  const actHtml = `<article class="storage-doc storage-doc-act">
    <h1>АКТ приема-передачи № ${pf(actNo, '***', 8)}</h1>
    <p style="text-align:center">от ${pf(actDate, '«**» *** 20** г.', 28)}<br>к Договору сезонного хранения автомобильных шин № ${pf(contractNo, '***', 8)}<br>от ${pf(contractDate, '«**» *** 20** г.', 28)}</p>
    <p>ИП Алгачян А.В., именуемый в дальнейшем "Хранитель", в лице Алгачян Армена Владимировича, действующего на основании ОГРНИП 304263531600581, ИНН 263600358206, и</p>
    <div class="storage-client-fields">
      <label>Имя: <span class="storage-client-field"><span class="pf storage-client-editable" contenteditable="plaintext-only" role="textbox" aria-label="Имя поклажедателя" spellcheck="false">${esc(fio)}</span></span></label>
      <label>Телефон: <span class="storage-client-field"><span class="pf storage-client-editable" contenteditable="plaintext-only" role="textbox" aria-label="Телефон поклажедателя" spellcheck="false">${esc(phone)}</span></span></label>
    </div>
    <p>именуемый в дальнейшем "Поклажедатель", с другой стороны, подписали настоящий Акт приема-передачи (далее «Акт») к Договору сезонного хранения автомобильных шин № ${pf(contractNo, '***', 8)} от ${pf(contractDate, '«**» *** 20**г.', 28)} (далее «Договор») о нижеследующем:</p>
    <p>Поклажедатель передает на хранение следующие Автошины / Колёса в сборе от автомобиля:</p>
    <p style="text-align:center"><b>${pf(record.car, '*******', 48)}</b></p>
    <p>в количестве ${pf(String(record.quantity), '4', 4)} штук, состояние – ${pf(condition, 'НОВЫЕ / Б.У.', 12)}<br>
    Размер: ${pf(record.tire_set, '**', 24)} — Автошины / Колёса в сборе<br>
    Производитель: ${pf(record.tire_brand, '***', 28)}<br>
    Дата производства: ${pf(record.prod_year ? String(record.prod_year) : null, '20**', 6)}<br>
    Сезонность: ${pf(record.season, '***', 28)}<br>
    Наличие колпачков (если колеса в сборе): ${pf(record.caps || dash, '-', 16)}<br>
    Наличие датчиков давления (если колеса в сборе): ${pf(record.sensors || dash, '-', 16)}<br>
    Остаточная высота протектора: ${pf(record.tread_mm ? String(record.tread_mm) : null, '*', 6)} мм<br>
    Наличие повреждений дисков (если колеса в сборе): ${pf(record.disk_damage || dash, '-', 16)}<br>
    Повреждения шин: ${pf(record.tire_damage || dash, '-', 16)}.</p>
    <p>Передача Автошин (колёс в сборе) Поклажедателем на хранение удостоверяется выдачей Поклажедателю второго экземпляра настоящего Акта, который возвращается Хранителю по окончании хранения.</p>
    <p>Срок хранения истекает ${pf(periodTo, '"**" *** 20** г.', 28)}</p>
    <p>Настоящий Акт составлен в двух экземплярах, имеющих равную юридическую силу, по одному для каждой из Сторон.</p>
    <p>Общий размер вознаграждения Хранителя за хранение и оказываемые услуги составляет ${pf(fee ? fee.toLocaleString('ru-RU') : null, '***', 14)}<br>
    (${pf(fee ? ruAmountWords(fee) : 'текстовый вид суммы', '***', 60)}) рублей, оплата указанного в настоящем пункте вознаграждения уплачивается в момент сдачи на хранение Автошин / Колёс в сборе.</p>
    <p class="doc-sign">Поклажедатель:       /         ____/    ${pf(fio, '****', 24)}/&nbsp;&nbsp;&nbsp;&nbsp;Хранитель: ___/А.В. Алгачян</p>
    <p>Тел. ${pf(phone, '***', 20)}&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Тел. 8 (962) 427-62-48</p>
    <p>М.П.</p>
    <p><b>Выдан с хранения</b></p>
    <p>Дата:_______________<br>Сумма оплаты:________________</p>
    <p>Поклажедатель:       /         ____/    Хранитель: /А.В. Алгачян</p>
    <p>Тел._____________________&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Тел. 8 (962) 427-62-48</p>
    <p>М.П.</p></article>`;
  storageDocWindow('Печать документов по хранению', `Запись №${record.id} · ${fio}. Динамические поля можно менять перед печатью.`, contractHtml + actHtml);
}

function clientFields() {
  return `<label class="field">Имя *<input name="name" maxlength="120" required></label>
    <label class="field">Телефон *<input name="phone" type="tel" inputmode="tel" pattern="(\\+7|8)\\d{10}" title="11 цифр, начинается с +7 или 8" placeholder="+79876543210" required></label>
    <label class="field full">Примечание<textarea name="note" maxlength="2000" placeholder="Например: предпочитает дешёвые китайские шины, Ford Focus 2 205/55/16"></textarea></label>`;
}

function readClient(values) {
  const phone = String(values.get('phone') || '').trim();
  const digits = phone.replace(/\D/g, '');
  if (digits.length !== 11 || !((phone.startsWith('+') && digits.startsWith('7')) || (!phone.startsWith('+') && digits.startsWith('8')))) {
    throw Error('Телефон должен содержать 11 цифр и начинаться с «+7» или «8».');
  }
  return {name:values.get('name').trim(), phone, note:values.get('note').trim() || null};
}

function clientCodePreview(name, phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  const code = `${String(name || '').trim().slice(0, 36)}${digits.slice(-4)}`;
  return code || '—';
}

async function submitWorkspaceForm(form, revision, path, payload, confirmation, method = 'POST') {
  if (form.dataset.saving) return;
  form.dataset.saving = 'true';
  const submit = form.querySelector('[type="submit"]');
  const errorBox = form.querySelector('.form-error');
  submit.disabled = true;
  errorBox.hidden = true;
  try {
    await api(path,{method,body:JSON.stringify(payload)});
    if (revision === workspaceRevision) workspace();
    message(confirmation,'success');
  } catch (error) {
    errorBox.textContent = error.message;
    errorBox.hidden = false;
  } finally {
    delete form.dataset.saving;
    submit.disabled = false;
  }
}

function clientForm(revision, client = null) {
  const host = document.getElementById('formHost');
  const branchSelect = isAdmin() && !client ? `<label class="field">База клиента<select name="branch_id">
    ${state.branches.map(branch => `<option value="${branch.id}">${esc(branch.name)}</option>`).join('')}
  </select></label>` : '';
  host.innerHTML = `<form class="modal" id="clientForm"><h2>${client ? 'Карточка клиента' : 'Новый клиент'}</h2>
    <p class="client-id-preview">ID клиента (создаётся автоматически): <b data-client-id>—</b></p>
    <div class="form-fields">${branchSelect}${clientFields()}</div>
    <p class="form-error" role="alert" hidden></p>
    <div class="form-actions"><button type="button" class="ghost-action" data-close-client-form>Отмена</button>
      <button type="submit" class="primary-action">${client ? 'Сохранить' : 'Создать клиента'}</button></div></form>`;
  const form = host.querySelector('form');
  const preview = form.querySelector('[data-client-id]');
  const updatePreview = () => { preview.textContent = clientCodePreview(form.elements.name.value, form.elements.phone.value); };
  form.oninput = updatePreview;
  form.onsubmit = event => {
    event.preventDefault();
    const values = new FormData(form);
    let clientData;
    try { clientData = readClient(values); } catch (error) {
      message(error.message);
      const box = form.querySelector('.form-error');
      box.textContent = error.message; box.hidden = false;
      return;
    }
    const branchQuery = (!client && isAdmin() && values.get('branch_id')) ? `?branch_id=${values.get('branch_id')}` : '';
    submitWorkspaceForm(form, revision, client ? '/clients/' + client.id : '/clients' + branchQuery,
      clientData, client ? 'Клиент обновлён.' : 'Клиент создан.', client ? 'PUT' : 'POST');
  };
  form.querySelector('[data-close-client-form]').onclick = () => host.replaceChildren();
  if (client) for (const key of ['name','phone','note']) form.elements[key].value = client[key] ?? '';
  updatePreview();
  form.elements.name.focus();
}

function orderForm(selected, clients, revision, order = null, presetClientId = null) {
  clients = clients || [];
  const formHost = document.getElementById('formHost');
  const dialog = order ? document.createElement('dialog') : null;
  if (dialog) {
    dialog.className = 'order-edit-dialog';
    dialog.setAttribute('aria-labelledby', 'orderFormTitle');
    dialog.addEventListener('close', () => dialog.remove(), {once:true});
    formHost.replaceChildren(dialog);
  }
  const host = dialog ?? formHost;
  const supplierOptions = suppliers.map(supplier => `<option>${esc(supplier)}</option>`).join('');
  const clientOptions = clients.map(client => `<option value="${client.id}" ${client.id === order?.client_id || client.id === presetClientId ? 'selected' : ''}>${esc(client.code || client.name)}</option>`).join('');
  const creating = !order && clients.length === 0;
  const lines = order?.items.length ? order.items
    : [selected ? {name: [selected.brand, selected.model].filter(Boolean).join(' '), unit_price: selected.price} : {}];
  const line = ({name = '', supplier = '', quantity = 1, unit_price = ''} = {}) => `<div class="form-fields order-line" data-order-item data-supplier="${esc(supplier)}">
    <div class="field line-supplier">
      <span class="field-label">Поставщик *</span>
      <select name="item_supplier" required>
        <option value="">Выберите поставщика</option>${supplierOptions}<option value="__other">Другой…</option>
      </select>
      <input name="item_supplier_other" maxlength="120" placeholder="Название поставщика" value="${esc(!suppliers.includes(supplier) && supplier ? supplier : '')}">
    </div>
    <label class="field">Наименование *<input name="item_name" maxlength="300" value="${esc(name)}" required placeholder="Например: Bridgestone Blizzak 255/45 R20"></label>
    <label class="field">Количество<input type="number" name="quantity" min="1" max="999" value="${esc(quantity)}" required></label>
    <label class="field">Цена за штуку, ₽<input type="number" name="unit_price" inputmode="decimal" min="0" step="0.01" value="${esc(unit_price)}"></label>
    <button type="button" class="line-remove" data-remove-item aria-label="Удалить позицию">×</button>
    <p class="order-line-sum" data-line-sum></p>
  </div>`;
  host.innerHTML = `<form class="modal order-form" id="orderForm">
    <div class="form-heading">
      <h2 id="orderFormTitle">${order ? `Изменить заказ №${order.id}` : 'Новый заказ'}</h2>
      ${order?.created_at ? `<span class="eyebrow">от ${esc(shortDate(order.created_at))}</span>` : ''}
    </div>
    <div class="form-fields">
      <div class="field full client-picker">
        <span class="field-label">Клиент *</span>
        <div class="segmented" role="group" aria-label="Клиент заказа">
          <button type="button" data-client-mode="existing" aria-pressed="${!creating}">Из списка</button>
          <button type="button" data-client-mode="new" aria-pressed="${creating}">Новый клиент</button>
        </div>
        <div class="client-existing" data-client-existing>
          <select name="client_id" aria-label="Клиент"><option value="">Выберите клиента</option>${clientOptions}</select>
          <button type="button" class="ghost-action" data-open-client>Профиль ↗</button>
        </div>
        <fieldset class="form-fields client-fields" data-client-new ${creating ? '' : 'hidden disabled'}><legend>Новый клиент</legend>${clientFields()}</fieldset>
      </div>
      <fieldset class="field full status-field">
        <legend>Статус</legend>
        <div class="segmented">${Object.entries(orderStatus).map(([value, label]) =>
          `<label class="tire-season-choice"><input type="radio" name="status" value="${value}" ${(order?.status || 'in_transit') === value ? 'checked' : ''}><span>${label}</span></label>`).join('')}</div>
      </fieldset>
      <div class="full order-items" data-order-items>${lines.map(line).join('')}</div>
      <div class="full"><button type="button" class="ghost-action" data-add-item>+ Позиция</button></div>
      <label class="field full">Комментарий<textarea name="comment" rows="2" maxlength="2000" placeholder="Например: предоплата 5 000 ₽, звонить перед приездом">${esc(order?.comment ?? '')}</textarea></label>
      <label class="field">Сумма заказа, ₽ *<input name="total_amount" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(order?.total_amount ?? '')}" required></label>
      <label class="field">Задаток, ₽<input name="deposit" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(order?.deposit ?? '5000')}" required></label>
      <label class="field">Ориентировочно до<input name="expected_receive_date" type="date" value="${esc(order?.expected_receive_date ?? '')}"></label>
      <div class="calc-line full"><span>Остаток</span><strong id="remainder">0 ₽</strong></div>
    </div>
    <p class="form-error" role="alert" hidden></p>
    <div class="form-actions"><button type="button" class="ghost-action" data-close-order>Отмена</button>
      <button type="submit" class="primary-action" ${order && !canEditBranch(order.branch_id) ? 'disabled title="Только просмотр"' : ''}>${order ? 'Сохранить изменения' : 'Создать заказ'}</button></div>
  </form>`;
  const form = host.querySelector('form');
  const controls = form.elements;
  const itemsHost = form.querySelector('[data-order-items]');
  const applySupplier = row => {
    const supplier = row.dataset.supplier || '';
    const select = row.querySelector('[name=item_supplier]');
    const other = row.querySelector('[name=item_supplier_other]');
    if (supplier && !suppliers.includes(supplier)) {
      select.value = '__other';
      other.hidden = other.disabled = false;
      other.required = true;
    } else {
      select.value = supplier;
      other.hidden = other.disabled = true;
      other.required = false;
      other.value = '';
    }
  };
  for (const row of form.querySelectorAll('[data-order-item]')) applySupplier(row);
  const recalc = () => {
    let total = 0;
    for (const row of form.querySelectorAll('[data-order-item]')) {
      const quantity = Number(row.querySelector('[name=quantity]').value) || 0;
      const price = Number(row.querySelector('[name=unit_price]').value) || 0;
      const sum = quantity * price;
      total += sum;
      row.querySelector('[data-line-sum]').textContent = sum ? `${money(sum)} ₽` : '';
    }
    if (!controls.total_amount.dataset.manual) controls.total_amount.value = total ? total.toFixed(2) : '';
    const deposit = Number(controls.deposit.value) || 0;
    form.querySelector('#remainder').textContent = `${money(Math.max(0, (Number(controls.total_amount.value) || 0) - deposit))} ₽`;
  };
  controls.total_amount.oninput = () => { controls.total_amount.dataset.manual = controls.total_amount.value === '' ? '' : 'true'; };
  controls.deposit.oninput = recalc;
  itemsHost.addEventListener('input', event => {
    if (event.target.name === 'quantity' || event.target.name === 'unit_price') recalc();
  });
  itemsHost.addEventListener('change', event => {
    if (event.target.name === 'item_supplier') {
      const row = event.target.closest('[data-order-item]');
      const other = row.querySelector('[name=item_supplier_other]');
      const custom = event.target.value === '__other';
      other.hidden = other.disabled = !custom;
      other.required = custom;
      if (!custom) other.value = '';
      else other.focus();
    }
  });
  itemsHost.addEventListener('click', event => {
    const remove = event.target.closest('[data-remove-item]');
    if (!remove) return;
    const row = remove.closest('[data-order-item]');
    if (form.querySelectorAll('[data-order-item]').length === 1) {
      row.insertAdjacentHTML('afterend', line());
      row.remove();
      applySupplier(itemsHost.lastElementChild);
      itemsHost.lastElementChild.querySelector('[name=item_name]')?.focus();
    } else row.remove();
    recalc();
  });
  form.querySelector('[data-add-item]').onclick = () => {
    itemsHost.insertAdjacentHTML('beforeend', line());
    applySupplier(itemsHost.lastElementChild);
    itemsHost.lastElementChild.querySelector('[name=item_name]').focus();
  };
  form.querySelector('[data-open-client]').onclick = () => {
    const client = clients.find(item => item.id === Number(controls.client_id.value));
    if (client) showClientCard(client, revision, clients);
    else message('Сначала выберите клиента из списка.');
  };
  form.querySelector('[data-close-order]').onclick = () => {
    if (dialog) dialog.close();
    else host.replaceChildren();
  };

  const modeButtons = form.querySelectorAll('[data-client-mode]');
  const existing = form.querySelector('[data-client-existing]');
  const newClient = form.querySelector('[data-client-new]');
  const switchClient = mode => {
    for (const button of modeButtons) button.setAttribute('aria-pressed', String(button.dataset.clientMode === mode));
    existing.hidden = controls.client_id.disabled = mode === 'new';
    newClient.hidden = newClient.disabled = mode !== 'new';
    controls.client_id.required = mode !== 'new';
  };
  modeButtons.forEach(button => { button.onclick = () => switchClient(button.dataset.clientMode); });
  switchClient(creating ? 'new' : 'existing');
  recalc();
  form.onsubmit = event => {
    event.preventDefault();
    const values = new FormData(form);
    const creatingNow = newClient.hidden === false;
    const items = [...form.querySelectorAll('[data-order-item]')].map(row => {
      const select = row.querySelector('[name=item_supplier]');
      const supplier = select.value === '__other' ? row.querySelector('[name=item_supplier_other]').value.trim() : select.value;
      const price = row.querySelector('[name=unit_price]').value;
      return {name: row.querySelector('[name=item_name]').value.trim(), supplier,
        quantity: Number(row.querySelector('[name=quantity]').value), unit_price: price || '0'};
    });
    const payload = {
      ...(creatingNow ? {new_client: readClient(values)} : {client_id: Number(values.get('client_id'))}),
      comment: values.get('comment').trim(),
      total_amount: values.get('total_amount'),
      deposit: values.get('deposit'),
      status: values.get('status'),
      expected_receive_date: values.get('expected_receive_date') || null,
      items
    };
    submitWorkspaceForm(form, revision, order ? `/orders/${order.id}` : '/orders', payload,
      order ? 'Изменения сохранены.' : (creatingNow ? 'Заказ и клиент созданы.' : 'Заказ создан.'), order ? 'PUT' : 'POST');
  };
  if (dialog) dialog.showModal();
  else controls.client_id.focus();
}

function loginView(){
  const demo = window.alautoPreview?.login;
  document.querySelector('.role-switch').innerHTML = demo
    ? '<span class="login-hint">Локальный демо-стенд · данные учебные</span>'
    : '<span class="login-hint">Войдите с рабочим логином сотрудника</span>';
  document.querySelector('.employee-tabs').innerHTML = '';
  employeeContent.innerHTML = `<form id="loginForm" class="modal visible">
    <h4>Вход для сотрудников</h4>
    <div class="form-fields">
      <div class="field full"><label>Логин</label><input name="login" autocomplete="username" required${demo ? ' value="admin"' : ''}></div>
      <div class="field full"><label>Пароль</label><input name="password" type="password" autocomplete="current-password" required${demo ? ' value="admin"' : ''}></div>
    </div>
    <p class="form-error" role="alert" hidden></p>
    <div class="form-actions"><button class="primary-action">Войти</button></div>
    ${demo ? `<p class="notice">Демо-доступ: <b>admin / admin</b> — администратор, <b>employee / employee</b> — сотрудник.</p>
      <div class="demo-accounts"><button type="button" class="ghost-action" data-demo-login="admin">Войти как администратор</button>
        <button type="button" class="ghost-action" data-demo-login="employee">Войти как сотрудник</button></div>` : ''}
  </form>`;
  loginForm.onsubmit = login;
  for (const button of employeeContent.querySelectorAll('[data-demo-login]')) {
    button.onclick = () => {
      loginForm.elements.login.value = button.dataset.demoLogin;
      loginForm.elements.password.value = button.dataset.demoLogin;
      loginForm.requestSubmit();
    };
  }
  loginForm.elements.login.focus();
}
async function login(e){
  e.preventDefault();
  const form = e.currentTarget;
  const f = new FormData(form);
  const errorBox = form.querySelector('.form-error');
  try{
    let d;
    if (window.alautoPreview) d = window.alautoPreview.login(f.get('login'), f.get('password'));
    else {
      const r = await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({username:f.get('login'),password:f.get('password')})});
      d = await r.json();
      if(!r.ok) throw Error(d.detail||'Не удалось войти');
    }
    state.user = {...d.user, token: d.access_token};
    if (!window.alautoPreview) localStorage.setItem('alauto_session', JSON.stringify(state.user));
    workspace();
  } catch(err){
    message(err.message);
    if (errorBox && form.isConnected) { errorBox.textContent = err.message; errorBox.hidden = false; }
  }
}
async function inventoryView(){if(window.alautoPreview?.employeeDemo) return demoInventoryView();employeeContent.innerHTML='<div class="workspace-header"><div><h3>Номенклатура</h3><p>Excel сначала проходит предварительную проверку.</p></div><button class="primary-action" id="addProduct">+ Товар</button></div><div id="formHost"></div><div class="upload-zone"><strong>Импорт из Excel</strong>Выберите .xlsx: данные не будут записаны до подтверждения.<br><input type="file" accept=".xlsx,.xlsm" id="excelImport"></div><div id="importResult"></div>';addProduct.onclick=productForm;excelImport.onchange=previewImport;
  const stockHost = document.createElement('div');
  stockHost.className = 'workspace-table';
  employeeContent.append(stockHost);
  await showOnecInventory(stockHost);
}
async function demoInventoryView() {
  const revision = workspaceRevision;
  const products = await api('/products');
  if (revision !== workspaceRevision) return;
  const rows = products.map(product => `<tr><td>${esc(product.brand)} ${esc(product.model)}</td><td>${money(product.price)} ₽</td><td>${esc(product.stock)}</td>
    <td><button type="button" class="ghost-action" data-product-id="${esc(product.id)}">Редактировать</button></td></tr>`).join('');
  employeeContent.innerHTML = workspaceHeading('Номенклатура', '+ Товар', 'addProduct') +
    `<div class="workspace-table"><table class="data-table"><thead><tr><th>Товар</th><th>Цена</th><th>Остаток</th><th>Действие</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  document.getElementById('addProduct').onclick = productForm;
  for (const button of employeeContent.querySelectorAll('[data-product-id]')) {
    button.onclick = () => {
      const product = products.find(row => String(row.id) === button.dataset.productId);
      const host = document.getElementById('formHost');
      host.innerHTML = `<form class="modal"><h2>${esc(product.model)}</h2><div class="form-fields">
        <label class="field">Цена, ₽<input name="price" type="number" min="0" step="0.01" required value="${esc(product.price)}"></label>
        <label class="field">Остаток<input name="stock" type="number" min="0" step="1" required value="${esc(String(product.stock).replace(/^>/, ''))}"></label>
        </div><p class="form-error" role="alert" hidden></p><div class="form-actions"><button class="primary-action" type="submit">Сохранить</button></div></form>`;
      const form = host.querySelector('form');
      form.onsubmit = event => {
        event.preventDefault();
        const values = new FormData(form);
        submitWorkspaceForm(form, revision, '/products/' + product.id,
          {price:Number(values.get('price')), stock:Number(values.get('stock'))}, 'Товар обновлён.', 'PUT');
      };
      form.elements.price.focus();
    };
  }
}
function productForm(){formHost.innerHTML='<form class="modal visible" id="productForm"><h4>Новый товар</h4><div class="form-fields"><div class="field"><label>Тип</label><select name="type" id="productType"><option value="tire">Шина</option><option value="wheel">Диск</option></select></div><div class="field"><label>Бренд *</label><input name="brand" required></div><div class="field"><label>Модель *</label><input name="model" required></div><div class="field"><label>Цена, ₽ *</label><input name="price" type="number" min="0" required></div><div class="field"><label>Остаток *</label><input name="stock" type="number" min="0" required></div><div class="field"><label id="specALabel">Ширина *</label><input name="a" required></div><div class="field"><label id="specBLabel">Профиль *</label><input name="b" required></div><div class="field"><label id="specCLabel">Диаметр *</label><input name="c" required></div></div><p class="notice" id="productHint">Шина будет добавлена как летняя с индексом нагрузки «—». Для полного набора характеристик используйте Excel.</p><div class="form-actions"><button class="primary-action">Сохранить</button></div></form>';const f=document.getElementById('productForm'),update=()=>{const tire=f.type.value==='tire';specALabel.textContent=tire?'Ширина *':'Диаметр *';specBLabel.textContent=tire?'Профиль *':'Разболтовка *';specCLabel.textContent=tire?'Диаметр *':'Цвет *';productHint.textContent=tire?'Шина будет добавлена как летняя с индексом нагрузки «—». Для полного набора характеристик используйте Excel.':'Для диска ширина 7J, ЦО 66.1 и ET 35 указываются по умолчанию; полный набор характеристик можно загрузить Excel.'};f.type.onchange=update;f.onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(f)),tire=d.type==='tire',payload={type:d.type,brand:d.brand,model:d.model,price:+d.price,stock:+d.stock,[tire?'tire':'wheel']:tire?{width:+d.a,profile:+d.b,diameter:+d.c,season:'Лето',load_index:'—'}:{diameter:+d.a,bolt_pattern:d.b,width:7,center_bore:66.1,et:35,color:d.c}};try{await api('/products',{method:'POST',body:JSON.stringify(payload)});message('Товар добавлен.','success');inventoryView();loadCatalog()}catch(x){message(x.message)}}}
async function previewImport(e) {
  const file = e.target.files[0];
  state.importRows = [];
  if (!file) return;
  importResult.innerHTML = '<p class="notice">Проверяем файл…</p>';
  try {
    const form = new FormData();
    form.append('file', file);
    const preview = await api('/import/products/preview', {method:'POST', body:form});
    state.importRows = preview.valid_rows;
    const rows = preview.valid_rows.map(({row, data:p, source_price}) => {
      const s = p.wheel || p.tire;
      return `<tr><td>${row}</td><td>${esc(p.model)}</td><td>${s.diameter}</td><td>${esc(s.bolt_pattern || '—')}</td><td>${esc(s.width)}</td><td>${esc(s.center_bore ?? '—')}</td><td>${esc(s.et ?? '—')}</td><td>${esc(s.color ?? '—')}</td><td>${money(source_price)}</td><td>${money(p.price)}</td></tr>`;
    }).join('');
    importResult.innerHTML = `<p class="notice">Готово к импорту: ${preview.valid_rows.length}. Ошибки: ${preview.errors.length}. Наценка: 25% к цене Excel, округление до копеек. В каталог попадёт продажная цена.</p>
      ${preview.errors.length ? `<ul class="import-errors">${preview.errors.map(x=>`<li>Строка ${x.row}: ${esc(x.message)}</li>`).join('')}</ul>` : ''}
      ${rows ? `<div style="overflow:auto;max-height:420px"><table class="data-table"><thead><tr><th>Строка</th><th>Модель</th><th>Диаметр</th><th>PCD</th><th>Ширина</th><th>ЦО</th><th>ET</th><th>Цвет</th><th>Excel, ₽</th><th>Продажа, ₽</th></tr></thead><tbody>${rows}</tbody></table></div><button class="primary-action" id="confirmImport">Подтвердить импорт с наценкой 25%</button>` : ''}`;
    document.getElementById('confirmImport')?.addEventListener('click', confirmImport);
  } catch (error) {
    importResult.innerHTML = `<p class="notice">${esc(error.message)}</p>`;
  }
}
async function confirmImport(){try{await api('/import/products/confirm',{method:'POST',body:JSON.stringify({rows:state.importRows})});state.importRows=[];message('Импорт подтверждён.','success');inventoryView();loadCatalog()}catch(e){message(e.message)}}
async function mailingsView(){try{const rows=await api('/mailings');employeeContent.innerHTML=`<div class="workspace-header"><div><h3>Рассылки</h3><p>${window.alautoPreview?.employeeDemo ? 'В деморежиме доступен просмотр черновиков.' : 'Сохраняются только черновики.'}</p></div></div><form id="mailingForm" class="mailing-card"><div class="field"><label>Тема</label><input name="subject" required></div><div class="field" style="margin-top:12px"><label>Текст</label><textarea name="text" required></textarea></div><div class="form-actions"><button class="primary-action">Сохранить черновик</button></div></form>${rows.length?`<table class="data-table"><tbody>${rows.map(m=>`<tr><td>${esc(m.subject)}</td><td>${esc(m.status)}</td></tr>`).join('')}</tbody></table>`:'<p class="empty-state">Черновиков пока нет.</p>'}`;mailingForm.onsubmit=async e=>{e.preventDefault();try{await api('/mailings',{method:'POST',body:JSON.stringify(Object.fromEntries(new FormData(e.currentTarget)))});message('Черновик сохранён.','success');mailingsView()}catch(x){message(x.message)}}}catch(e){employeeContent.innerHTML=`<p class="empty-state">${esc(e.message)}</p>`}}
function openDrawer(tab = 'orders', product = null) {
  if (window.alautoPreview && !window.alautoPreview.employeeDemo) {
    message('Кабинет и заказы доступны в рабочей версии сайта.');
    return;
  }
  state.tab = tab;
  state.selected = product;
  toggleDrawer(true);
  state.user ? workspace() : loginView();
}
if (!window.alautoPreview) {
  try { state.user = JSON.parse(localStorage.getItem('alauto_session')); } catch (_) { state.user = null; }
}
document.querySelectorAll('.nav-link[data-view]').forEach(button => {
  button.onclick = () => switchView(button.dataset.view);
});
filterForm.addEventListener('input', updateFilterButton);
filterForm.onsubmit = event => {
  event.preventDefault();
  if (showProducts.disabled) return;
  loadCatalog();
  productGrid.scrollIntoView({behavior:'smooth', block:'start'});
};
filterForm.onreset = () => setTimeout(() => {
  for (const picker of filterForm.querySelectorAll('.tire-size-picker[open]')) picker.open = false;
  wheelFit.refresh();
  updateFilterButton();
  loadCatalog();
});
employeeEntry.onclick = () => openDrawer();
closeDrawer.onclick = () => toggleDrawer(false);
document.getElementById('workspaceBrand').onclick = () => toggleDrawer(false);
renderFilters();
renderSourceButtons();
loadCatalog();

// Запрет изменения чисел в полях ввода колесом мыши (2026-11-28) — действует на всех формах.
document.addEventListener('wheel', event => {
  const target = event.target;
  if (target instanceof HTMLInputElement && target.type === 'number' && document.activeElement === target) {
    event.preventDefault();
  }
}, {passive:false});

// При открытии сайта кабинет сотрудника сразу проваливается к списку заказов (2026-11-28).
if (state.user) openDrawer('orders');

async function showOnecInventory(host) {
  host.textContent = 'Загрузка остатков своего склада…';
  try {
    const list = await api('/products');
    if (!host.isConnected) return;
    const own = list.filter(p => p.active && p.supplier === 'Свой склад (1С)');
    if (!own.length) {
      host.textContent = 'На своём складе пока нет опубликованных позиций из 1С.';
      return;
    }
    const rows = own.map(p => `<tr><td>${p.type === 'tire' ? 'Шина' : 'Диск'}</td>
      <td>${esc(p.brand)} ${esc(p.model)}</td><td>${money(p.price)} ₽</td><td>${esc(p.stock)} шт.</td></tr>`).join('');
    host.innerHTML = `<table class="data-table"><caption>Свой склад · 1С</caption>
      <thead><tr><th>Тип</th><th>Товар</th><th>Цена</th><th>Остаток</th></tr></thead><tbody>${rows}</tbody></table>`;
  } catch {
    if (host.isConnected) host.textContent = 'Не удалось загрузить остатки своего склада. Откройте раздел повторно.';
  }
}





















