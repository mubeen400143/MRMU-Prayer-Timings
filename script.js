// --- Configuration & State ---
const DEFAULT_COORDS = { lat: 21.3891, lon: 39.8579 }; // Makkah
const STORAGE_KEYS = { lat: 'prayer_lat', lon: 'prayer_lon', method: 'prayer_method', locationName: 'prayer_location_name', asrSchool: 'prayer_asr_school' };
const PRAYER_ORDER = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
let monthCache = null; // {year, month, data: [...days]}
let selectedDate = null; // YYYY-MM-DD
let currentDayTimings = null; // api response for selected day
let countdownInterval = null;
let currentCoords = { ...DEFAULT_COORDS };
let currentLocationLabel = 'Default (Makkah, Saudi Arabia)';

// --- Utility Functions ---
function qs(id){return document.getElementById(id);} 
function showLoading(flag){qs('loading').classList.toggle('hidden', !flag);} 
function formatDateISO(dateObj){return dateObj.toISOString().slice(0,10);} 
function parseTimeToDate(timeStr, baseDate){
  // timeStr e.g. "05:12" or "05:12 (EST)"
  const clean = timeStr.split(' ')[0];
  const [h,m] = clean.split(':').map(Number);
  const d = new Date(baseDate);
  d.setHours(h,m,0,0);
  return d;
}

function loadPersisted(){
  const lat = localStorage.getItem(STORAGE_KEYS.lat);
  const lon = localStorage.getItem(STORAGE_KEYS.lon);
  const method = localStorage.getItem(STORAGE_KEYS.method);
  const locName = localStorage.getItem(STORAGE_KEYS.locationName);
  const asrSchool = localStorage.getItem(STORAGE_KEYS.asrSchool);
  if(method) qs('calc-method').value = method;
  if(asrSchool) qs('asr-school').value = asrSchool;
  if(lat && lon){
    currentCoords.lat = parseFloat(lat); currentCoords.lon = parseFloat(lon);
  }
  if(locName){ currentLocationLabel = locName; }
  updateLocationDisplay();
}

function persist(lat, lon, method, locationName, asrSchool){
  if(lat!==undefined) localStorage.setItem(STORAGE_KEYS.lat, lat);
  if(lon!==undefined) localStorage.setItem(STORAGE_KEYS.lon, lon);
  if(method!==undefined) localStorage.setItem(STORAGE_KEYS.method, method);
  if(locationName!==undefined) localStorage.setItem(STORAGE_KEYS.locationName, locationName);
  if(asrSchool!==undefined) localStorage.setItem(STORAGE_KEYS.asrSchool, asrSchool);
}

function updateLocationDisplay(){
  const el = qs('location-display');
  el.innerHTML = `Location: <strong>${currentLocationLabel}</strong>`;
}

function setLocation(lat, lon, label){
  currentCoords.lat = parseFloat(lat);
  currentCoords.lon = parseFloat(lon);
  if(label) currentLocationLabel = label;
  updateLocationDisplay();
  persist(lat, lon, undefined, currentLocationLabel);
}

// --- City Search & Reverse Geocode ---
let citySearchTimer = null;
qs('city-search').addEventListener('input', (e)=>{
  const q = e.target.value.trim();
  const resultsBox = qs('city-results');
  if(citySearchTimer) clearTimeout(citySearchTimer);
  if(!q){ resultsBox.classList.remove('active'); resultsBox.innerHTML=''; return; }
  citySearchTimer = setTimeout(()=> performCitySearch(q), 420);
});

async function performCitySearch(query){
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, { headers: { 'Accept': 'application/json' } });
    if(!res.ok) throw new Error('Search failed');
    const data = await res.json();
    renderCityResults(data);
  } catch(e){
    console.error(e); renderCityResults([]);
  }
}

function renderCityResults(items){
  const box = qs('city-results');
  box.innerHTML='';
  if(!items.length){ box.classList.remove('active'); return; }
  items.forEach((item,i)=>{
    const btn = document.createElement('button');
    const main = item.display_name.split(',')[0];
    const country = item.address?.country || '';
    const state = item.address?.state || item.address?.region || '';
    const sub = [state, country].filter(Boolean).join(', ');
    btn.setAttribute('role','option');
    btn.setAttribute('aria-selected','false');
    btn.innerHTML = `<div class="main">${main}</div><div class="sub">${sub}</div>`;
    btn.addEventListener('click', ()=>{
      const label = sub? `${main}, ${sub}` : main;
      setLocation(item.lat, item.lon, label);
      box.classList.remove('active'); box.innerHTML='';
      qs('city-search').value = main;
      refreshAllForCurrentSettings();
    });
    box.appendChild(btn);
  });
  box.classList.add('active');
}

document.addEventListener('click', (e)=>{
  if(!e.target.closest('.field')){ qs('city-results').classList.remove('active'); }
});

async function reverseGeocode(lat, lon){
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}`;
    const res = await fetch(url);
    if(!res.ok) throw new Error('Reverse failed');
    const data = await res.json();
    const addr = data.address || {};
    const city = addr.city || addr.town || addr.village || addr.hamlet || addr.suburb || 'Unknown';
    const country = addr.country || '';
    const label = country? `${city}, ${country}` : city;
    setLocation(lat, lon, label);
  } catch(e){
    console.warn('Reverse geocode failed', e);
    setLocation(lat, lon, `${lat.toFixed(2)}, ${lon.toFixed(2)}`);
  }
}

function updateDateTime() {
  const now = new Date();
  qs("date-time").innerText = now.toLocaleString();
}
setInterval(updateDateTime, 1000); updateDateTime();

// --- API Fetchers ---
async function fetchDay(lat, lon, date, method, school){
  try {
    showLoading(true);
    const [year, month, day] = date.split('-');
    const formattedDate = `${day}-${month}-${year}`;
  const url = `https://api.aladhan.com/v1/timings/${formattedDate}?latitude=${lat}&longitude=${lon}&method=${method}&school=${school}`;
    const res = await fetch(url);
    if(!res.ok) throw new Error('Failed to fetch day timings');
    const json = await res.json();
    return json.data;
  } catch(e){
    console.error(e);
    alert('Could not load prayer times for selected day.');
    return null;
  } finally { showLoading(false); }
}

async function fetchMonth(lat, lon, year, month, method, school){
  try {
    showLoading(true);
  const url = `https://api.aladhan.com/v1/calendar?latitude=${lat}&longitude=${lon}&method=${method}&month=${month}&year=${year}&school=${school}`;
    const res = await fetch(url);
    if(!res.ok) throw new Error('Failed to fetch month');
    const json = await res.json();
    return json.data; // array
  } catch(e){
    console.error(e);
    alert('Could not load calendar for month.');
    return [];
  } finally { showLoading(false); }
}

// --- Rendering ---
function renderDay(data){
  if(!data) return;
  currentDayTimings = data;
  const container = qs('prayer-times');
  container.innerHTML = '';

  const timings = data.timings;
  const ordered = ['Fajr','Imsak','Sunrise','Dhuhr','Asr','Maghrib','Isha'];

  ordered.forEach(name => {
    const value = timings[name];
    const item = document.createElement('div');
    item.className = 'prayer-card fade-in';
    item.dataset.prayer = name;
    item.innerHTML = `<div class="p-name">${name}</div><div class="p-time">${value}</div>`;
    container.appendChild(item);
  });

  qs('hijri-date').innerText = `Hijri: ${data.date.hijri.date} (${data.date.hijri.weekday.ar})`;
  qs('timezone-label').innerText = data.meta.timezone;

  const extra = qs('extra-info');
  extra.innerHTML = `
    <div class="info-grid">
      <div><span>Sunrise</span><strong>${timings.Sunrise}</strong></div>
      <div><span>Sunset</span><strong>${timings.Sunset}</strong></div>
      <div><span>Midnight</span><strong>${timings.Midnight}</strong></div>
      <div><span>First Third</span><strong>${timings.Firstthird || '-'}</strong></div>
      <div><span>Last Third</span><strong>${timings.Lastthird || '-'}</strong></div>
    </div>`;

  highlightNextPrayer();
}

function renderCalendar(year, month, data){
  const cal = qs('calendar');
  cal.innerHTML = '';
  const label = qs('calendar-month-label');
  const monthName = new Date(year, month-1, 1).toLocaleDateString(undefined, {month:'long', year:'numeric'});
  label.textContent = monthName;

  const weekdayHeader = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const headerRow = document.createElement('div');
  headerRow.className = 'cal-row header';
  weekdayHeader.forEach(w=>{
    const c=document.createElement('div');c.textContent=w;headerRow.appendChild(c);
  });
  cal.appendChild(headerRow);

  const firstDay = new Date(year, month-1, 1).getDay();
  const daysInMonth = new Date(year, month, 0).getDate();
  let row = document.createElement('div'); row.className = 'cal-row';
  // leading blanks
  for(let i=0;i<firstDay;i++){ const blank = document.createElement('div'); blank.className='cal-cell blank'; row.appendChild(blank); }
  for(let day=1; day<=daysInMonth; day++){
    if(row.children.length===7){ cal.appendChild(row); row=document.createElement('div'); row.className='cal-row'; }
    const idx = day-1; const dayData = data[idx];
    const cell = document.createElement('button');
    cell.type='button';
    cell.className='cal-cell';
    const iso = `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
    cell.dataset.date=iso;
    cell.innerHTML = `<span class="d">${day}</span><span class="mini">${dayData?.timings?.Fajr?.split(' ')[0]||''}</span>`;
    if(selectedDate===iso) cell.classList.add('selected');
    cell.addEventListener('click',()=>{
      selectedDate = iso;
      document.querySelectorAll('.cal-cell.selected').forEach(el=>el.classList.remove('selected'));
      cell.classList.add('selected');
      // Use cached day
      renderDay(dayData);
      qs('date-picker').value = iso;
    });
    row.appendChild(cell);
  }
  if(row.children.length) cal.appendChild(row);
}

// --- Next Prayer & Countdown ---
function highlightNextPrayer(){
  if(!currentDayTimings) return;
  const baseDate = new Date(selectedDate);
  const now = new Date();
  let nextName=null, nextTimeDate=null;
  PRAYER_ORDER.forEach(name=>{
    const tStr = currentDayTimings.timings[name];
    if(!tStr) return;
    const tDate = parseTimeToDate(tStr, baseDate);
    // if date is today; else adjust base date when selected date not today
    if(selectedDate===formatDateISO(now) && tDate < now) return; // skip past
    if(!nextTimeDate || tDate < nextTimeDate){ nextTimeDate=tDate; nextName=name; }
  });
  qs('next-prayer-name').textContent = nextName || '—';
  // highlight card
  document.querySelectorAll('.prayer-card').forEach(card=>{
    card.classList.toggle('next', card.dataset.prayer===nextName);
  });
  startCountdown(nextTimeDate);
}

function startCountdown(target){
  clearInterval(countdownInterval);
  if(!target){ qs('countdown').textContent='--:--:--'; return; }
  function tick(){
    const now = new Date();
    let diff = target - now;
    if(selectedDate !== formatDateISO(now)) { // if viewing other day
      qs('countdown').textContent='Selected Day'; return;
    }
    if(diff <= 0){ highlightNextPrayer(); return; }
    const h = Math.floor(diff/3600000); diff%=3600000;
    const m = Math.floor(diff/60000); diff%=60000;
    const s = Math.floor(diff/1000);
    qs('countdown').textContent = `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
  }
  tick();
  countdownInterval = setInterval(tick, 1000);
}

// --- Events ---
qs('apply').addEventListener('click', async ()=>{
  const date = qs('date-picker').value || formatDateISO(new Date());
  const method = qs('calc-method').value;
  const school = qs('asr-school').value;
  persist(undefined, undefined, method, undefined, school);
  selectedDate = date;
  await ensureMonthData(currentCoords.lat, currentCoords.lon, method, school, date);
  const [y,m,d] = date.split('-');
  renderCalendar(+y, +m, monthCache.data);
  const dayData = monthCache.data[Number(d)-1];
  renderDay(dayData);
});

qs('use-location').addEventListener('click', ()=>{
  if(!navigator.geolocation) return alert('Geolocation not supported');
  navigator.geolocation.getCurrentPosition(pos=>{
    reverseGeocode(pos.coords.latitude, pos.coords.longitude);
    refreshAllForCurrentSettings();
  }, ()=> alert('Could not get location.')); 
});

qs('prev-month').addEventListener('click', async ()=> changeMonth(-1));
qs('next-month').addEventListener('click', async ()=> changeMonth(1));

async function changeMonth(delta){
  if(!selectedDate) return;
  const dateObj = new Date(selectedDate);
  dateObj.setMonth(dateObj.getMonth()+delta,1);
  const newISO = formatDateISO(dateObj);
  const method = qs('calc-method').value;
  const school = qs('asr-school').value;
  selectedDate = newISO;
  qs('date-picker').value = newISO;
  await ensureMonthData(currentCoords.lat, currentCoords.lon, method, school, newISO);
  renderCalendar(dateObj.getFullYear(), dateObj.getMonth()+1, monthCache.data);
  // default select first day
  const dayData = monthCache.data[dateObj.getDate()-1];
  renderDay(dayData);
}

async function ensureMonthData(lat, lon, method, school, date, force){
  const [y,m] = date.split('-').map(Number);
  if(!force && monthCache && monthCache.year===y && monthCache.month===m && monthCache.method===method && monthCache.school===school && monthCache.lat==lat && monthCache.lon==lon) return;
  const data = await fetchMonth(lat, lon, y, m, method, school);
  monthCache = {year:y, month:m, data, method, school, lat, lon};
}

qs('date-picker').addEventListener('change', async (e)=>{
  const date = e.target.value;
  if(!date) return;
  const method = qs('calc-method').value;
  const school = qs('asr-school').value;
  selectedDate = date;
  await ensureMonthData(currentCoords.lat, currentCoords.lon, method, school, date);
  const [y,m,d]=date.split('-');
  renderCalendar(+y,+m, monthCache.data);
  renderDay(monthCache.data[Number(d)-1]);
});

qs('asr-school').addEventListener('change', async ()=>{
  const method = qs('calc-method').value;
  const school = qs('asr-school').value;
  persist(undefined, undefined, undefined, undefined, school);
  const date = selectedDate || formatDateISO(new Date());
  await ensureMonthData(currentCoords.lat, currentCoords.lon, method, school, date, true);
  const [y,m,d]=date.split('-');
  renderCalendar(+y,+m, monthCache.data);
  renderDay(monthCache.data[Number(d)-1]);
});

async function refreshAllForCurrentSettings(){
  const method = qs('calc-method').value;
  const school = qs('asr-school').value;
  const date = selectedDate || formatDateISO(new Date());
  await ensureMonthData(currentCoords.lat, currentCoords.lon, method, school, date);
  const [y,m,d]=date.split('-');
  renderCalendar(+y,+m, monthCache.data);
  renderDay(monthCache.data[Number(d)-1]);
}

// --- Initialization ---
(async function init(){
  loadPersisted();
  const today = formatDateISO(new Date());
  selectedDate = today;
  qs('date-picker').value = today;
  const method = qs('calc-method').value;
  const school = qs('asr-school').value;
  persist(currentCoords.lat, currentCoords.lon, method, currentLocationLabel, school);
  await ensureMonthData(currentCoords.lat, currentCoords.lon, method, school, today);
  const [y,m,d]=today.split('-');
  renderCalendar(+y,+m, monthCache.data);
  renderDay(monthCache.data[Number(d)-1]);
})();

// Periodic refresh for countdown highlight if viewing today
setInterval(()=>{
  if(selectedDate === formatDateISO(new Date())) highlightNextPrayer();
}, 60000);
