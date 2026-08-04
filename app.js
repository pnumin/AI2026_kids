// Global State
let rawData = [];
let filteredData = [];
let map = null;
let markerClusterGroup = null;
let selectedFacilityTypes = new Set();
let allFacilityTypes = [];
let currentCCTVFilter = 'ALL';
let currentSearchQuery = '';

// Custom DivIcons for CCTV Y (Blue) and N (Red)
const createMarkerIcon = (isCCTV) => {
  const color = isCCTV ? '#3b82f6' : '#ef4444';
  const iconClass = isCCTV ? 'fa-video' : 'fa-video-slash';
  const shadowColor = isCCTV ? 'rgba(59, 130, 246, 0.5)' : 'rgba(239, 68, 68, 0.5)';
  
  return L.divIcon({
    className: 'custom-div-icon',
    html: `
      <div style="
        background-color: ${color};
        width: 24px;
        height: 24px;
        border-radius: 50%;
        border: 2px solid #ffffff;
        box-shadow: 0 0 10px ${shadowColor}, 0 2px 5px rgba(0,0,0,0.3);
        display: flex;
        align-items: center;
        justify-content: center;
        color: #ffffff;
        font-size: 11px;
        cursor: pointer;
        transition: transform 0.2s ease;
      ">
        <i class="fa-solid ${iconClass}"></i>
      </div>
    `,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -12]
  });
};

const blueIcon = createMarkerIcon(true);
const redIcon = createMarkerIcon(false);

// Initialize Map
function initMap() {
  map = L.map('map', {
    center: [36.2, 127.8], // Korea Center
    zoom: 7,
    zoomControl: false
  });

  // Add Custom Zoom Control to top right
  L.control.zoom({ position: 'topright' }).addTo(map);

  // High quality CartoDB Voyager Map Tiles
  L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    subdomains: 'abcd',
    maxZoom: 19
  }).addTo(map);

  // Initialize Marker Cluster Group
  markerClusterGroup = L.markerClusterGroup({
    disableClusteringAtZoom: 16,
    maxClusterRadius: 45,
    spiderfyOnMaxZoom: true,
    showCoverageOnHover: false
  });
  map.addLayer(markerClusterGroup);
}

// Load and Parse CSV Data
async function loadData() {
  const loadingOverlay = document.getElementById('loading-overlay');
  const loadingStatus = document.getElementById('loading-status');

  try {
    loadingStatus.textContent = 'CSV 파일을 읽는 중입니다...';
    const response = await fetch('전국어린이보호구역표준데이터.csv');
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    
    const arrayBuffer = await response.arrayBuffer();
    loadingStatus.textContent = '한글 인코딩(CP949) 변환 중입니다...';
    
    // Decode with EUC-KR / CP949 decoder
    const decoder = new TextDecoder('euc-kr');
    const csvText = decoder.decode(arrayBuffer);
    
    loadingStatus.textContent = '데이터 구조화 및 좌표 분석 중...';
    
    Papa.parse(csvText, {
      header: true,
      skipEmptyLines: true,
      complete: function (results) {
        processParsedData(results.data);
        loadingOverlay.style.opacity = '0';
        setTimeout(() => {
          loadingOverlay.style.display = 'none';
        }, 400);
      },
      error: function (err) {
        console.error('PapaParse error:', err);
        loadingStatus.textContent = 'CSV 파싱 오류 발생!';
      }
    });

  } catch (error) {
    console.error('Failed to load CSV:', error);
    loadingStatus.innerHTML = `<span style="color:#ef4444;">데이터 로딩 실패: ${error.message}</span><br>로컬 서버 환경에서 실행 중인지 확인해주세요.`;
  }
}

// Process Raw Data
function processParsedData(data) {
  const typeCounts = {};
  rawData = [];

  data.forEach((row, index) => {
    const lat = parseFloat(row['위도']);
    const lng = parseFloat(row['경도']);

    // Validate coordinates within South Korea boundaries
    if (!isNaN(lat) && !isNaN(lng) && lat > 33.0 && lat < 39.5 && lng > 124.0 && lng < 132.0) {
      const type = (row['시설종류'] || '미분류').trim();
      const cctvRaw = (row['CCTV설치여부'] || '').trim().toUpperCase();
      const isCCTV = cctvRaw === 'Y';
      
      const roadAddress = (row['소재지도로명주소'] || '').trim();
      const jibunAddress = (row['소재지지번주소'] || '').trim();
      const address = roadAddress || jibunAddress || '주소 정보 없음';
      
      const item = {
        id: index,
        lat: lat,
        lng: lng,
        facilityName: (row['대상시설명'] || '이름 없음').trim(),
        facilityType: type,
        address: address,
        cctvInstalled: isCCTV,
        cctvCount: row['CCTV설치대수'] || '0',
        roadWidth: (row['보호구역도로폭'] || '').trim() || '정보 없음',
        policeStation: (row['관할경찰서명'] || '').trim() || '정보 없음'
      };

      rawData.push(item);
      typeCounts[type] = (typeCounts[type] || 0) + 1;
    }
  });

  // Extract facility types sorted alphabetically
  allFacilityTypes = Object.keys(typeCounts).sort();
  selectedFacilityTypes = new Set(allFacilityTypes);

  renderFacilityTypeCheckboxes(typeCounts);
  applyFilters();
}

// Render Checkbox UI for Facility Types
function renderFacilityTypeCheckboxes(typeCounts) {
  const container = document.getElementById('facility-types-list');
  container.innerHTML = '';

  allFacilityTypes.forEach(type => {
    const count = typeCounts[type] || 0;
    const itemEl = document.createElement('label');
    itemEl.className = 'checkbox-item';
    itemEl.innerHTML = `
      <div class="checkbox-info">
        <input type="checkbox" value="${type}" checked>
        <span class="checkbox-text">${type}</span>
      </div>
      <span class="badge-count">${count.toLocaleString()}</span>
    `;

    const checkbox = itemEl.querySelector('input');
    checkbox.addEventListener('change', (e) => {
      if (e.target.checked) {
        selectedFacilityTypes.add(type);
      } else {
        selectedFacilityTypes.delete(type);
      }
      applyFilters();
    });

    container.appendChild(itemEl);
  });
}

// Apply Filters to Map & Statistics
function applyFilters() {
  filteredData = rawData.filter(item => {
    // 1. CCTV Filter
    if (currentCCTVFilter === 'Y' && !item.cctvInstalled) return false;
    if (currentCCTVFilter === 'N' && item.cctvInstalled) return false;

    // 2. Facility Type Filter
    if (!selectedFacilityTypes.has(item.facilityType)) return false;

    // 3. Search Query Filter
    if (currentSearchQuery) {
      const q = currentSearchQuery.toLowerCase();
      const matchName = item.facilityName.toLowerCase().includes(q);
      const matchAddr = item.address.toLowerCase().includes(q);
      const matchPolice = item.policeStation.toLowerCase().includes(q);
      const matchType = item.facilityType.toLowerCase().includes(q);
      if (!matchName && !matchAddr && !matchPolice && !matchType) return false;
    }

    return true;
  });

  renderMarkers();
  updateStats();
}

// Render Markers on Map with Leaflet MarkerCluster
function renderMarkers() {
  markerClusterGroup.clearLayers();

  const markers = filteredData.map(item => {
    const icon = item.cctvInstalled ? blueIcon : redIcon;
    const marker = L.marker([item.lat, item.lng], { icon: icon });

    // Custom Popup Card Content
    const cctvBadge = item.cctvInstalled 
      ? `<span class="popup-tag blue"><i class="fa-solid fa-video"></i> CCTV 설치</span>`
      : `<span class="popup-tag red"><i class="fa-solid fa-video-slash"></i> CCTV 미설치</span>`;

    const popupHtml = `
      <div class="popup-card">
        <div class="popup-header">
          <h4 class="popup-title">${escapeHtml(item.facilityName)}</h4>
          ${cctvBadge}
        </div>
        <div class="popup-body">
          <div class="popup-row">
            <i class="fa-solid fa-school"></i>
            <span class="label">시설종류</span>
            <span class="value">${escapeHtml(item.facilityType)}</span>
          </div>
          <div class="popup-row">
            <i class="fa-solid fa-location-dot"></i>
            <span class="label">주소</span>
            <span class="value">${escapeHtml(item.address)}</span>
          </div>
          <div class="popup-row">
            <i class="fa-solid fa-ruler-horizontal"></i>
            <span class="label">도로폭</span>
            <span class="value">${escapeHtml(item.roadWidth)}</span>
          </div>
          <div class="popup-row">
            <i class="fa-solid fa-building-shield"></i>
            <span class="label">관할경찰서</span>
            <span class="value">${escapeHtml(item.policeStation)}</span>
          </div>
        </div>
      </div>
    `;

    marker.bindPopup(popupHtml, { maxWidth: 300 });
    return marker;
  });

  markerClusterGroup.addLayers(markers);
}

// Update Top Floating Statistics Bar
function updateStats() {
  const totalCount = filteredData.length;
  const installedCount = filteredData.filter(d => d.cctvInstalled).length;
  const notInstalledCount = totalCount - installedCount;
  const rate = totalCount > 0 ? ((installedCount / totalCount) * 100).toFixed(1) : 0;

  document.getElementById('stat-total').textContent = totalCount.toLocaleString();
  document.getElementById('stat-installed').textContent = installedCount.toLocaleString();
  document.getElementById('stat-not-installed').textContent = notInstalledCount.toLocaleString();
  document.getElementById('stat-rate').textContent = `${rate}%`;
}

// Helper: Escape HTML strings to prevent XSS
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// Bind UI Event Handlers
function setupEventListeners() {
  // CCTV Radio Buttons
  document.querySelectorAll('input[name="cctv-filter"]').forEach(radio => {
    radio.addEventListener('change', (e) => {
      currentCCTVFilter = e.target.value;
      applyFilters();
    });
  });

  // Search Input with Debounce & Clear Button
  const searchInput = document.getElementById('search-input');
  const clearBtn = document.getElementById('clear-search-btn');
  let searchTimeout = null;

  searchInput.addEventListener('input', (e) => {
    currentSearchQuery = e.target.value.trim();
    
    if (currentSearchQuery) {
      clearBtn.classList.remove('hidden');
    } else {
      clearBtn.classList.add('hidden');
    }

    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
      applyFilters();
    }, 250);
  });

  clearBtn.addEventListener('click', () => {
    searchInput.value = '';
    currentSearchQuery = '';
    clearBtn.classList.add('hidden');
    applyFilters();
  });

  // Quick Select All / Deselect All Buttons
  document.getElementById('select-all-types').addEventListener('click', () => {
    selectedFacilityTypes = new Set(allFacilityTypes);
    document.querySelectorAll('#facility-types-list input[type="checkbox"]').forEach(cb => cb.checked = true);
    applyFilters();
  });

  document.getElementById('deselect-all-types').addEventListener('click', () => {
    selectedFacilityTypes.clear();
    document.querySelectorAll('#facility-types-list input[type="checkbox"]').forEach(cb => cb.checked = false);
    applyFilters();
  });

  // Reset Filters Button
  document.getElementById('reset-filters-btn').addEventListener('click', () => {
    document.getElementById('cctv-all').checked = true;
    currentCCTVFilter = 'ALL';
    
    searchInput.value = '';
    currentSearchQuery = '';
    clearBtn.classList.add('hidden');

    selectedFacilityTypes = new Set(allFacilityTypes);
    document.querySelectorAll('#facility-types-list input[type="checkbox"]').forEach(cb => cb.checked = true);

    applyFilters();
  });

  // Mobile Sidebar Toggle
  const sidebar = document.getElementById('sidebar');
  const openSidebarBtn = document.getElementById('open-sidebar-btn');
  const toggleSidebarBtn = document.getElementById('toggle-sidebar-btn');

  openSidebarBtn.addEventListener('click', () => {
    sidebar.classList.add('open');
  });

  toggleSidebarBtn.addEventListener('click', () => {
    sidebar.classList.remove('open');
  });
}

// DOM Ready Initialization
document.addEventListener('DOMContentLoaded', () => {
  initMap();
  setupEventListeners();
  loadData();
});
