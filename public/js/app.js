      // Hàm tải động thư viện html2canvas khi người dùng click yêu cầu xuất ảnh
      function loadHtml2Canvas() {
        return new Promise((resolve, reject) => {
          if (window.html2canvas) {
            resolve(window.html2canvas);
            return;
          }
          const script = document.createElement('script');
          script.src = "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js";
          script.onload = () => resolve(window.html2canvas);
          script.onerror = () => reject(new Error("Không thể nạp thư viện html2canvas"));
          document.head.appendChild(script);
        });
      }

      // Helper function to call Gemini (gemini-2.5-flash) with robust retry for high reliability
      async function fetchGeminiWithFallback(currentKey, requestBody) {
        const primaryModel = "gemini-2.5-flash";
        const maxRetries = 3;
        let delayMs = 1000;

        for (let attempt = 1; attempt <= maxRetries; attempt++) {
          try {
            const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${primaryModel}:generateContent?key=${currentKey}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(requestBody)
            });
            if (response.ok) {
              return response;
            }
            console.warn(`[Warning] Model ${primaryModel} failed on attempt ${attempt}/${maxRetries} with status ${response.status}.`);
            if (attempt === maxRetries) {
              return response;
            }
          } catch (err) {
            console.warn(`[Warning] Model ${primaryModel} failed on attempt ${attempt}/${maxRetries} with error:`, err);
            if (attempt === maxRetries) {
              throw err;
            }
          }
          await new Promise(resolve => setTimeout(resolve, delayMs));
          delayMs *= 2;
        }
      }

      // Hàm hiện thông báo xác nhận tự chế sang trọng, tương thích hoàn hảo trong iframe sandbox
      function showCustomConfirm(title, message, proceedText = "Xác nhận", proceedColor = "#16a34a", icon = "⚠️", iconBg = "rgba(249, 115, 22, 0.1)", iconBorder = "#fee2e2") {
        return new Promise((resolve) => {
          const modal = document.getElementById('customConfirmModal');
          if (!modal) {
            console.warn("customConfirmModal not found, resolving true");
            resolve(true);
            return;
          }
          const titleEl = document.getElementById('customConfirmTitle');
          const msgEl = document.getElementById('customConfirmMessage');
          const btnCancel = document.getElementById('btnConfirmCancel');
          const btnProceed = document.getElementById('btnConfirmProceed');
          const iconEl = document.getElementById('customConfirmIcon');
          const iconWrap = document.getElementById('customConfirmIconWrap');
          
          if (titleEl) titleEl.textContent = title;
          if (msgEl) msgEl.textContent = message;
          if (btnProceed) {
            btnProceed.textContent = proceedText;
            btnProceed.style.background = proceedColor;
            btnProceed.style.boxShadow = `0 4px 6px -1px ${proceedColor}40`;
          }
          if (iconEl) iconEl.textContent = icon;
          if (iconWrap) {
            iconWrap.style.background = iconBg;
            iconWrap.style.borderColor = iconBorder;
          }
          
          console.log("Opening custom confirm modal...");
          modal.style.display = 'flex';
          modal.style.pointerEvents = 'auto'; // Kích hoạt sự kiện click tuyệt đối trực tiếp bằng JS
          const childDiv = modal.querySelector('div');
          requestAnimationFrame(() => {
            modal.style.opacity = '1';
            if (childDiv) childDiv.style.transform = 'scale(1)';
          });
          
          const cleanup = (value) => {
            console.log("Cleaning up custom confirm. Value selected: " + value);
            modal.style.opacity = '0';
            modal.style.pointerEvents = 'none'; // Vô hiệu hóa click khi đóng modal
            if (childDiv) childDiv.style.transform = 'scale(0.9)';
            if (btnCancel) btnCancel.onclick = null;
            if (btnProceed) btnProceed.onclick = null;
            setTimeout(() => {
              modal.style.display = 'none';
              resolve(value);
            }, 250);
          };
          
          if (btnCancel) {
            btnCancel.onclick = (e) => {
              if (e) {
                e.preventDefault();
                e.stopPropagation();
              }
              cleanup(false);
            };
          }
          if (btnProceed) {
            btnProceed.onclick = (e) => {
              if (e) {
                e.preventDefault();
                e.stopPropagation();
              }
              cleanup(true);
            };
          }
        });
      }
      window.showCustomConfirm = showCustomConfirm;

      // Khởi tạo theme tức thì để tránh giật lag nhấp nháy giao diện
      (function() {
        const savedTheme = localStorage.getItem('app-theme') || 'light';
        document.documentElement.setAttribute('data-theme', savedTheme);
      })();

      // Khai báo các biến trạng thái toàn cục trước để tránh lỗi TDZ (Temporal Dead Zone)
      function checkAdminLoginStatus() {
        try {
          const raw = localStorage.getItem('admin_login_session');
          if (!raw) return false;
          const data = JSON.parse(raw);
          if (!data || !data.timestamp) return false;
          const thirtyDays = 30 * 24 * 60 * 60 * 1000;
          if (Date.now() - data.timestamp > thirtyDays) {
            localStorage.removeItem('admin_login_session');
            return false;
          }
          return true;
        } catch (e) {
          return false;
        }
      }
      window.checkAdminLoginStatus = checkAdminLoginStatus;

      let isAdminLoggedIn = checkAdminLoginStatus();
      if (isAdminLoggedIn) {
        try {
          document.cookie = "admin_logged_in=true; path=/; max-age=" + (30 * 86400) + "; SameSite=Lax; Secure";
        } catch (e) {}
      }
      let supabaseUrl = localStorage.getItem("supabase_url") || "";
      let supabaseAnonKey = localStorage.getItem("supabase_anon_key") || "";
      let isSupabaseConnected = false;
      const supabaseTable = "properties_hometea";
      let supabaseHasViewsColumn = true;
      const cardImageIndexes = {};
      let currentFilteredProducts = [];
      let displayedProductLimit = 12;

      function getPropertyEffectiveTime(p) {
        if (!p) return 0;
        const tUp = p.updated_at || p.updatedAt ? new Date(p.updated_at || p.updatedAt).getTime() : 0;
        const tCr = p.created_at || p.createdAt ? new Date(p.created_at || p.createdAt).getTime() : 0;
        const maxTime = Math.max(isNaN(tUp) ? 0 : tUp, isNaN(tCr) ? 0 : tCr);
        if (maxTime > 0) return maxTime;
        const numId = parseInt(p.id) || 0;
        return numId > 1000000000 ? numId * 1000 : numId;
      }
      window.getPropertyEffectiveTime = getPropertyEffectiveTime;

      function formatFloors(floors) {
        if (floors === undefined || floors === null) return "Đất trống";
        const val = parseInt(floors);
        if (isNaN(val)) return floors || 'Đất trống';
        if (val === 0) return "Đất trống";
        if (val === 1) return "Cấp 4";
        return `${val} tầng`;
      }

      function cleanImageUrlsList(input) {
        if (!input) return [];
        let rawItems = [];
        if (Array.isArray(input)) {
          rawItems = input;
        } else if (typeof input === 'string') {
          const trimmed = input.trim();
          if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
            try {
              const p = JSON.parse(trimmed);
              if (Array.isArray(p)) rawItems = p;
              else rawItems = [trimmed];
            } catch (e) {
              rawItems = [trimmed];
            }
          } else {
            rawItems = [trimmed];
          }
        }
        const cleaned = [];
        const seenNormalized = new Set();
        for (const it of rawItems) {
          if (!it) continue;
          if (typeof it === 'string') {
            const s = it.trim();
            if (s.startsWith('[') && s.endsWith(']')) {
              try {
                const sub = JSON.parse(s);
                if (Array.isArray(sub)) {
                  for (const subItem of sub) {
                    if (subItem && typeof subItem === 'string' && subItem.trim() !== '') {
                      const cleanSub = subItem.trim().replace(/^http:\/\//i, 'https://').split('?')[0].replace(/\/+$/, '');
                      if (!seenNormalized.has(cleanSub)) {
                        seenNormalized.add(cleanSub);
                        cleaned.push(subItem.trim());
                      }
                    }
                  }
                  continue;
                }
              } catch (e) {}
            }
            if (s !== '') {
              const cleanS = s.replace(/^http:\/\//i, 'https://').split('?')[0].replace(/\/+$/, '');
              if (!seenNormalized.has(cleanS)) {
                seenNormalized.add(cleanS);
                cleaned.push(s);
              }
            }
          }
        }
        return cleaned.filter(url => 
          typeof url === 'string' && 
          url.trim() !== '' && 
          !url.trim().startsWith('[') && 
          !url.trim().startsWith('{')
        );
      }
      window.cleanImageUrlsList = cleanImageUrlsList;

      function createSlug(title) {
        // Bảng chuyển đổi tiếng Việt có dấu → không dấu
        const map = {
          'à|á|ạ|ả|ã|â|ầ|ấ|ậ|ẩ|ẫ|ă|ằ|ắ|ặ|ẳ|ẵ': 'a',
          'è|é|ẹ|ẻ|ẽ|ê|ề|ế|ệ|ể|ễ': 'e',
          'ì|í|ị|ỉ|ĩ': 'i',
          'ò|ó|ọ|ỏ|õ|ô|ồ|ố|ộ|ổ|ỗ|ơ|ờ|ớ|ợ|ở|ỡ': 'o',
          'ù|ú|ụ|ủ|ũ|ư|ừ|ứ|ự|ử|ữ': 'u',
          'ỳ|ý|ỵ|ỷ|ỹ': 'y',
          'đ': 'd',
          'À|Á|Ạ|Ả|Ã|Â|Ầ|Ấ|Ậ|Ẩ|Ẫ|Ă|Ằ|Ắ|Ặ|Ẳ|Ẵ': 'a',
          'È|É|Ẹ|Ẻ|Ẽ|Ê|Ề|Ế|Ệ|Ể|Ễ': 'e',
          'Ì|Í|Ị|Ỉ|Ĩ': 'i',
          'Ò|Ó|Ọ|Ỏ|Õ|Ô|Ồ|Ố|Ộ|Ổ|Ỗ|Ơ|Ờ|Ớ|Ợ|Ở|Ỡ': 'o',
          'Ù|Ú|Ụ|Ủ|Ũ|Ư|Ừ|Ứ|Ự|Ử|Ữ': 'u',
          'Ỳ|Ý|Ỵ|Ỷ|Ỹ': 'y',
          'Đ': 'd'
        };
        let str = title || '';
        if (typeof str !== 'string') {
          str = String(str);
        }
        for (const [pattern, replacement] of Object.entries(map)) {
          str = str.replace(new RegExp(pattern, 'g'), replacement);
        }
        return str
          .replace(/[^\w\s-]/g, '')   // bỏ ký tự đặc biệt và emoji
          .replace(/[\s_]+/g, '-')    // khoảng trắng → gạch ngang
          .replace(/-+/g, '-')        // nhiều gạch liên tiếp → 1 gạch
          .replace(/^-+|-+$/g, '')    // bỏ gạch đầu/cuối
          .toLowerCase();
      }

      function getPublicDisplayAddress(p) {
        if (!p) return "";
        let streetVal = p.street ? p.street.trim() : "";
        let wardVal = p.ward ? p.ward.trim() : "";
        if (streetVal !== "" || wardVal !== "") {
          let parts = [];
          if (streetVal !== "") {
            parts.push(streetVal);
          }
          if (wardVal !== "") {
            let w = wardVal;
            if (!w.toLowerCase().startsWith("phường")) {
              w = "Phường " + w;
            }
            parts.push(w);
          }
          parts.push("TP. Thủ Đức, TP.HCM");
          return parts.join(", ");
        }
        let addr = p.address || "";
        let hn = (p.houseNumber || p.house_number || "").trim();
        if (hn !== "") {
          let regex = new RegExp("^" + hn.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&') + "\\s*,?\\s*", "i");
          addr = addr.replace(regex, "");
        }
        return addr || "TP. Thủ Đức, TP.HCM";
      }

      /* ==========================================
         1. DỮ LIỆU SẢN PHẨM MẪU CHẤT LƯỢNG CAO (MẢNG CƠ SỞ)
         ========================================== */
      const initialDefaultData = [];

      // Cơ chế tự động giải phóng cache khi hệ thống cập nhật phiên bản mới (chuyển đổi Cloud mới)
      const APP_CACHE_VERSION = "v4.0_new_cloud";
      const savedVersion = localStorage.getItem("app_cache_version");
      if (savedVersion !== APP_CACHE_VERSION) {
        [
          "property_data",
          "supabase_url",
          "supabase_anon_key",
          "supabase_project_sig",
          "local_property_views",
          "local_price_reductions",
          "system_activity_logs",
          "local_shares",
          "contact_leads"
        ].forEach((k) => localStorage.removeItem(k));
        try {
          Object.keys(sessionStorage).forEach((k) => {
            if (k.startsWith("viewed_prop_")) sessionStorage.removeItem(k);
          });
        } catch (e) {}
        supabaseUrl = "";
        supabaseAnonKey = "";
        localStorage.setItem("app_cache_version", APP_CACHE_VERSION);
      }

      let propertyData = JSON.parse(localStorage.getItem('property_data'));
      if (!Array.isArray(propertyData) || propertyData.length === 0) {
        propertyData = [...initialDefaultData];
      }
      
      // Khắc phục an toàn: Chuyển đổi toàn bộ các mã ID lớn hơn giới hạn Integer 2147483647 về dạng giây an toàn
      propertyData.forEach(p => {
        if (p && p.id && parseInt(p.id) > 2147483647) {
          const oldId = p.id;
          p.id = Math.floor(parseInt(p.id) / 1000);
          console.log(`Đã chuẩn hóa ID lớn ${oldId} thành ID an toàn ${p.id}`);
        }
        if (p && !p.publish_status && !p.publishStatus) {
          if (p.badge && /bản\s*nháp/i.test(p.badge)) {
            p.publish_status = 'draft';
            p.publishStatus = 'draft';
          } else {
            p.publish_status = 'published';
            p.publishStatus = 'published';
          }
        }
      });
      
      const startLocalViews = JSON.parse(localStorage.getItem('local_property_views') || '{}');
      const startPriceReductions = JSON.parse(localStorage.getItem('local_price_reductions') || '{}');
      propertyData.forEach(p => {
        if (p && p.id && startLocalViews[p.id]) {
          p.views = Math.max(p.views || 0, startLocalViews[p.id]);
        }
        if (p && p.id && startPriceReductions[p.id]) {
          p.priceReducedAt = startPriceReductions[p.id];
        }
      });
      let lastSavedPropertyId = null;
      let currentHomeTab = 'all';
      let currentAdminSubTab = 'all';
      let showSuspectDuplicates = false;
      let duplicateGroupsCache = null;

      function escapeHtml(str) {
        if (str === undefined || str === null) return '';
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }
      window.escapeHtml = escapeHtml;

      let toastTimeoutId = null;
      function showToast(message, isSuccess = true) {
        const toast = document.getElementById('toastNotification');
        const msgSpan = document.getElementById('toastMessage');
        if (!toast || !msgSpan) return;
        msgSpan.textContent = message;
        toast.style.backgroundColor = isSuccess ? '#065f46' : '#991b1b';
        toast.style.borderLeftColor = isSuccess ? '#34d399' : '#f87171';
        toast.classList.add('show');
        if (toastTimeoutId) clearTimeout(toastTimeoutId);
        toastTimeoutId = setTimeout(() => {
          toast.classList.remove('show');
        }, 3500);
      }
      window.showToast = showToast;

      async function uploadBase64ToCloudinary(base64Data, folder = 'thanhtrabds') {
        if (!base64Data || typeof base64Data !== 'string') return '';
        if (!base64Data.startsWith('data:image/')) return base64Data;
        try {
          const res = await fetch('/api/upload', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ image: base64Data, folder })
          });
          if (res.ok) {
            const data = await res.json();
            if (data && data.success && (data.secure_url || data.url)) {
              return data.secure_url || data.url;
            }
          }
        } catch (err) {
          console.warn('Lỗi upload qua /api/upload, kiểm tra cấu hình Cloudinary:', err);
        }
        try {
          let cloudName = '';
          let uploadPreset = '';
          try {
            const cfgRes = await fetch('/api/system?action=supabase-config', { cache: 'no-store' });
            if (cfgRes.ok) {
              const cfg = await cfgRes.json();
              if (cfg.cloudinaryCloudName) cloudName = cfg.cloudinaryCloudName;
              if (cfg.cloudinaryUploadPreset) uploadPreset = cfg.cloudinaryUploadPreset;
            }
          } catch (e) {}
          if (cloudName && uploadPreset) {
            const fd = new FormData();
            fd.append('file', base64Data);
            fd.append('upload_preset', uploadPreset);
            fd.append('folder', folder);
            const clRes = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
              method: 'POST',
              body: fd
            });
            if (clRes.ok) {
              const clData = await clRes.json();
              if (clData.secure_url || clData.url) return clData.secure_url || clData.url;
            }
          }
        } catch (fallbackErr) {
          console.warn('Fallback upload Cloudinary thất bại:', fallbackErr);
        }
        if (typeof showToast === 'function') {
          showToast('⚠️ Chưa cấu hình Cloudinary mới hoặc tải ảnh thất bại!', false);
        }
        return base64Data;
      }
      window.uploadBase64ToCloudinary = uploadBase64ToCloudinary;

      function invalidateDuplicateCache() {
        duplicateGroupsCache = null;
      }
      window.invalidateDuplicateCache = invalidateDuplicateCache;

      function logSystemActivity(type, message) {
        try {
          const logs = JSON.parse(localStorage.getItem('system_activity_logs') || '[]');
          logs.unshift({
            id: Date.now(),
            type: String(type || 'INFO').toUpperCase(),
            message: String(message || ''),
            time: new Date().toLocaleTimeString('vi-VN', { hour12: false })
          });
          if (logs.length > 60) logs.length = 60;
          localStorage.setItem('system_activity_logs', JSON.stringify(logs));
          if (typeof renderSystemLogs === 'function') renderSystemLogs();
        } catch (e) {}
      }
      window.logSystemActivity = logSystemActivity;

      function clearSystemLogs() {
        localStorage.removeItem('system_activity_logs');
        if (typeof renderSystemLogs === 'function') renderSystemLogs();
        showToast('Đã xóa toàn bộ nhật ký hoạt động!', true);
      }
      window.clearSystemLogs = clearSystemLogs;

      function mapSupabasePropertyRow(item) {
        if (!item) return null;
        const imgListCleaned = cleanImageUrlsList(item.img_list || item.imgList || item.img);
        const firstImg = item.img && typeof item.img === 'string' && !item.img.trim().startsWith('[')
          ? item.img
          : (imgListCleaned.length > 0 ? imgListCleaned[0] : '');
        const numericPrice = item.price !== undefined && item.price !== null && item.price !== '' ? Number(item.price) : 0;
        const rawOldPrice = item.old_price !== undefined && item.old_price !== null
          ? Number(item.old_price)
          : (item.oldPrice !== undefined && item.oldPrice !== null
            ? Number(item.oldPrice)
            : (item.gia_cu !== undefined && item.gia_cu !== null ? Number(item.gia_cu) : null));
        const publishStatus = item.publish_status || item.publishStatus || ((item.badge && /bản\s*nháp/i.test(item.badge)) ? 'draft' : 'published');
        const isSoldFlag = item.is_sold === true || item.is_sold === 'true' || item.isSold === true;
        return {
          id: item.id,
          ma_tk: item.ma_tk || '',
          title: item.title || '',
          price: isNaN(numericPrice) ? 0 : numericPrice,
          oldPrice: rawOldPrice !== null && !isNaN(rawOldPrice) ? rawOldPrice : null,
          old_price: rawOldPrice !== null && !isNaN(rawOldPrice) ? rawOldPrice : null,
          gia_cu: item.gia_cu !== undefined && item.gia_cu !== null ? Number(item.gia_cu) : null,
          gia_nguon: item.gia_nguon !== undefined && item.gia_nguon !== null ? Number(item.gia_nguon) : null,
          gia_nguon_cho_duyet: item.gia_nguon_cho_duyet !== undefined && item.gia_nguon_cho_duyet !== null ? Number(item.gia_nguon_cho_duyet) : null,
          isPriceReduced: item.is_price_reduced === true || item.is_price_reduced === 'true' || item.isPriceReduced === true,
          is_price_reduced: item.is_price_reduced === true || item.is_price_reduced === 'true' || item.isPriceReduced === true,
          priceUpdatedAt: item.price_updated_at || item.priceUpdatedAt || item.ngay_doi_gia || null,
          price_updated_at: item.price_updated_at || item.priceUpdatedAt || item.ngay_doi_gia || null,
          ngay_doi_gia: item.ngay_doi_gia || null,
          priceText: item.price_text || item.priceText || (numericPrice ? `${numericPrice} Tỷ` : 'Thỏa thuận'),
          price_text: item.price_text || item.priceText || (numericPrice ? `${numericPrice} Tỷ` : 'Thỏa thuận'),
          ward: item.ward || '',
          direction: item.direction || 'Không xác định',
          floors: item.floors !== undefined && item.floors !== null ? Number(item.floors) : 0,
          badge: item.badge || '',
          address: item.address || '',
          img: firstImg,
          imgList: imgListCleaned,
          desc: item.desc || '',
          noi_dung_tho: item.noi_dung_tho || '',
          bai_dang_tho: item.bai_dang_tho || '',
          area: item.area !== undefined && item.area !== null ? Number(item.area) : 0,
          houseNumber: item.house_number || item.houseNumber || '',
          house_number: item.house_number || item.houseNumber || '',
          loaiViTri: item.loai_vi_tri || item.loaiViTri || 'hem_xe_hoi',
          loai_vi_tri: item.loai_vi_tri || item.loaiViTri || 'hem_xe_hoi',
          street: item.street || '',
          width: item.width !== undefined && item.width !== null ? Number(item.width) : 0,
          bedrooms: item.bedrooms !== undefined && item.bedrooms !== null ? Number(item.bedrooms) : 0,
          bathrooms: item.bathrooms !== undefined && item.bathrooms !== null ? Number(item.bathrooms) : 0,
          legal: item.legal || 'Sổ hồng riêng',
          views: Number(item.views) || 0,
          publish_status: publishStatus,
          publishStatus: publishStatus,
          published_at: item.published_at || item.publishedAt || item.created_at || item.createdAt || null,
          publishedAt: item.published_at || item.publishedAt || item.created_at || item.createdAt || null,
          is_featured: item.is_featured === true || item.is_featured === 'true',
          featured_at: item.featured_at || null,
          featured_label: item.featured_label || '',
          isSold: isSoldFlag,
          is_sold: isSoldFlag,
          created_at: item.created_at || item.createdAt || null,
          updated_at: item.updated_at || item.updatedAt || null
        };
      }
      window.mapSupabasePropertyRow = mapSupabasePropertyRow;

      function savePropertyDataToStorage() {
        if (typeof invalidateDuplicateCache === 'function') {
          invalidateDuplicateCache();
        }
        try {
          localStorage.setItem('property_data', JSON.stringify(propertyData));
        } catch (e) {
          console.warn("LocalStorage quota exceeded! Trying to save light fallback version to conserve space...", e);
          try {
            const placeholderSvg = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='800' height='600'><rect width='100%' height='100%' fill='%230c1524'/><text x='50%' y='50%' dominant-baseline='middle' text-anchor='middle' font-family='sans-serif' font-size='28' fill='%23f97316' font-weight='bold'>THANH TRA BDS</text></svg>";
            const lighterData = propertyData.map(item => {
              const copy = { ...item };
              if (copy.img && copy.img.startsWith('data:image/')) {
                copy.img = placeholderSvg;
              }
              if (Array.isArray(copy.imgList)) {
                copy.imgList = copy.imgList.map(imgStr => {
                  if (imgStr && imgStr.startsWith('data:image/')) {
                    return placeholderSvg;
                  }
                  return imgStr;
                });
              } else if (typeof copy.imgList === 'string' && copy.imgList.startsWith('data:image/')) {
                copy.imgList = placeholderSvg;
              }
              return copy;
            });
            localStorage.setItem('property_data', JSON.stringify(lighterData));
            console.log("Successfully saved lightweight backup of properties to LocalStorage.");
          } catch (innerError) {
            console.error("Critical: Storage space severely constrained. Removing property cache completely to avoid application freeze.", innerError);
            try {
              localStorage.removeItem('property_data');
            } catch (rErr) {}
          }
        }
      }

      async function autoMigrateBase64Properties() {
        let hasChanges = false;
        for (let i = 0; i < propertyData.length; i++) {
          const item = propertyData[i];
          let itemChanged = false;
          
          if (item.img && typeof item.img === 'string' && item.img.startsWith('data:image/') && item.img.includes(';base64,')) {
            console.log(`Đang re-upload ảnh chính base64 của tin ${item.id} (${item.title || ""})...`);
            const secureUrl = await uploadBase64ToCloudinary(item.img);
            if (secureUrl) {
              item.img = secureUrl;
              itemChanged = true;
            }
          }
          
          if (Array.isArray(item.imgList)) {
            const newList = [];
            let listChanged = false;
            for (let j = 0; j < item.imgList.length; j++) {
              const url = item.imgList[j];
              if (url && typeof url === 'string' && url.startsWith('data:image/') && url.includes(';base64,')) {
                console.log(`Đang re-upload ảnh con #${j+1} base64 của tin ${item.id}...`);
                const secureUrl = await uploadBase64ToCloudinary(url);
                if (secureUrl) {
                  newList.push(secureUrl);
                  listChanged = true;
                } else {
                  newList.push(url);
                }
              } else {
                newList.push(url);
              }
            }
            if (listChanged) {
              item.imgList = newList;
              itemChanged = true;
            }
          }
          
          if (itemChanged) {
            hasChanges = true;
            if (isSupabaseConnected && supabaseUrl && supabaseAnonKey) {
              try {
                const bodyPayload = {
                  id: item.id,
                  title: item.title,
                  price: item.price,
                  price_text: item.priceText,
                  ward: item.ward,
                  direction: item.direction,
                  floors: item.floors,
                  badge: item.badge,
                  address: item.address,
                  img: item.img,
                  img_list: JSON.stringify(item.imgList),
                  desc: item.desc,
                  area: item.area,
                  house_number: item.houseNumber,
                  street: item.street,
                  width: item.width,
                  bedrooms: item.bedrooms,
                  bathrooms: item.bathrooms,
                  legal: item.legal,
                  views: item.views
                };

                if (!supabaseHasViewsColumn) {
                  delete bodyPayload.views;
                }

                const url = `${supabaseUrl}/rest/v1/${supabaseTable}?id=eq.${item.id}`;
                await fetch(url, {
                  method: 'PATCH',
                  headers: {
                    'apikey': supabaseAnonKey,
                    'Authorization': `Bearer ${supabaseAnonKey}`,
                    'Content-Type': 'application/json',
                    'Prefer': 'return=minimal'
                  },
                  body: JSON.stringify(bodyPayload)
                });
                console.log(`Đã đồng bộ tin ${item.id} sau khi dọn dẹp base64 lên Supabase.`);
              } catch (err) {
                console.error(`Không thể đồng bộ tin ${item.id} lên Supabase:`, err);
              }
            }
          }
        }
        
        if (hasChanges) {
          savePropertyDataToStorage();
          applyFilters();
          renderAdminTable();
          console.log("Đã tự động rà soát & dọn dẹp dữ liệu ảnh cũ dạng base64 thành công.");
        }
      }

      /* ==========================================
         2. BỘ LỌC TÌM KIẾM SẢN PHẨM REALTIME (KHÔNG LOAD LẠI TRANG)
         ========================================== */
      const btnToggleAdvanced = document.getElementById('btnToggleAdvanced');
      const filterCollapsibleContent = document.getElementById('filterCollapsibleContent');
      const toggleText = document.getElementById('toggleText');
      const toggleChevron = document.getElementById('toggleChevron');
      const mainSearchKeyword = document.getElementById('mainSearchKeyword');

      function toggleFilters(forceOpen = null) {
        if (!filterCollapsibleContent) return;
        const isOpen = filterCollapsibleContent.classList.contains('expanded');
        const nextState = forceOpen !== null ? forceOpen : !isOpen;

        if (nextState) {
          filterCollapsibleContent.style.maxHeight = "1000px"; // high enough value
          filterCollapsibleContent.classList.add('expanded');
          if (toggleText) toggleText.textContent = "Thu gọn bộ lọc";
          if (toggleChevron) toggleChevron.style.transform = "rotate(180deg)";
        } else {
          filterCollapsibleContent.style.maxHeight = "0px";
          filterCollapsibleContent.classList.remove('expanded');
          if (toggleText) toggleText.textContent = "Bộ lọc nâng cao";
          if (toggleChevron) toggleChevron.style.transform = "rotate(0deg)";
        }
      }

      if (btnToggleAdvanced) {
        btnToggleAdvanced.addEventListener('click', (e) => {
          e.stopPropagation();
          toggleFilters();
        });
      }

      const filterKeyword = document.getElementById('filterKeyword');

      // Tự động đồng bộ trường nhập liệu và kích hoạt hiển thị bộ lọc
      if (mainSearchKeyword) {
        mainSearchKeyword.addEventListener('focus', () => {
          toggleFilters(true);
        });
        mainSearchKeyword.addEventListener('input', (e) => {
          if (filterKeyword) {
            filterKeyword.value = e.target.value;
          }
          applyFilters();
        });
      }

      if (filterKeyword) {
        filterKeyword.addEventListener('input', (e) => {
          if (mainSearchKeyword) {
            mainSearchKeyword.value = e.target.value;
          }
          applyFilters();
        });
      }
      const filterWard = document.getElementById('filterWard');
      const filterDirection = document.getElementById('filterDirection');
      const filterAreaMin = document.getElementById('filterAreaMin');
      const filterAreaMax = document.getElementById('filterAreaMax');
      const filterFloorsMin = document.getElementById('filterFloorsMin');
      const filterFloorsMax = document.getElementById('filterFloorsMax');
      const filterStreet = document.getElementById('filterStreet');
      const filterPriceMin = document.getElementById('filterPriceMin');
      const filterPriceMax = document.getElementById('filterPriceMax');
      const productsGrid = document.getElementById('productsGrid');
      const statCountText = document.getElementById('statCountText');
      const btnResetFilters = document.getElementById('btnResetFilters');

      // Hàm hiển thị hiệu ứng skeleton loading khi đang tải sản phẩm từ Cloud
      function renderSkeletons() {
        if (!productsGrid) return;
        productsGrid.innerHTML = '';
        for (let i = 0; i < 6; i++) {
          productsGrid.innerHTML += `
            <div class="skeleton-card">
              <div class="skeleton-image"></div>
              <div class="skeleton-body">
                <style>
                  /* Thêm một số thuộc tính animation phụ trợ trực tiếp nếu cần */
                </style>
                <div style="display: flex; gap: 8px; margin-bottom: 12px; align-items: center;">
                  <div class="skeleton-line" style="width: 70px; height: 16px; margin-bottom: 0;"></div>
                  <div class="skeleton-line" style="width: 80px; height: 16px; margin-bottom: 0;"></div>
                </div>
                <div class="skeleton-line-title" style="height: 20px;"></div>
                <div class="skeleton-line-paragraph" style="height: 14px;"></div>
                <div class="skeleton-line-paragraph" style="width: 90%; height: 14px;"></div>
                <div class="skeleton-grid">
                  <div class="skeleton-spec" style="height: 14px;"></div>
                  <div class="skeleton-spec" style="height: 14px;"></div>
                  <div class="skeleton-spec" style="height: 14px;"></div>
                  <div class="skeleton-spec" style="height: 14px;"></div>
                </div>
                <hr style="border: 0; border-top: 1px solid #f1f5f9; margin-bottom: 12px;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                  <div class="skeleton-line" style="width: 100px; height: 20px; margin-bottom: 0;"></div>
                  <div class="skeleton-line" style="width: 60px; height: 20px; margin-bottom: 0;"></div>
                </div>
              </div>
            </div>
          `;
        }
      }

      // Hàm sao chép liên kết chia sẻ của từng sản phẩm chứa mã căn ?id=X
      function fallbackCopyText(text) {
        const textArea = document.createElement("textarea");
        textArea.value = text;
        textArea.style.top = "0";
        textArea.style.left = "0";
        textArea.style.position = "fixed";
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        try {
          const successful = document.execCommand('copy');
          if (successful) {
            showToast('Đã sao chép liên kết chia sẻ của căn này!', true);
          } else {
            showToast('Không tự động sao chép được liên kết!', false);
          }
        } catch (err) {
          showToast('Có lỗi xảy ra khi sao chép liên kết!', false);
        }
        document.body.removeChild(textArea);
      }

      function copyShareLink(id) {
        try {
          const p = propertyData.find(item => String(item.id) === String(id));
          const slug = p ? createSlug(p.title) : '';
          const shareUrl = slug ? `https://thanhtrabds.vercel.app/chitiet/${id}-${slug}` : `https://thanhtrabds.vercel.app/chitiet?id=${id}`;
          
          // Ghi nhận lượt chia sẻ
          try {
            const shares = JSON.parse(localStorage.getItem('local_shares') || '{"fb":0,"zalo":0,"copy":0}');
            shares.copy = (shares.copy || 0) + 1;
            localStorage.setItem('local_shares', JSON.stringify(shares));
            const nameStr = p ? p.title : `ID: ${id}`;
            logSystemActivity('SHARE', `Người dùng sao chép liên kết chia sẻ nhà phố: "${nameStr.substring(0, 30)}..."`);
          } catch (errShare) {
            console.error("Lỗi ghi nhận share:", errShare);
          }

          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(shareUrl).then(() => {
              showToast('Đã sao chép liên kết chia sẻ của căn này!', true);
            }).catch(() => {
              fallbackCopyText(shareUrl);
            });
          } else {
            fallbackCopyText(shareUrl);
          }
        } catch (e) {
          console.error(e);
          showToast('Có lỗi xảy ra khi sao chép liên kết!', false);
        }
      }

      // Hàm tối ưu hóa URL hình ảnh từ Cloudinary dynamically ở phía client-side
      function getOptimizedCloudinaryUrl(url, width, height, watermark = false) {
        if (!url) return "";
        if (url.includes("res.cloudinary.com") && url.includes("/image/upload/")) {
          const params = ["f_auto", "q_auto"];
          if (width) params.push(`w_${width}`);
          if (height) {
            params.push(`h_${height}`);
            params.push("c_fill");
          } else if (width) {
            params.push("c_limit");
          }

          let transformStr = params.join(",");
          if (watermark) {
            transformStr += "/l_thanhtra-watermark,w_0.3,fl_relative,o_60,g_south,y_15,fl_layer_apply";
          }

          return url.replace("/image/upload/", `/image/upload/${transformStr}/`);
        }
        if (url.includes("images.unsplash.com")) {
          try {
            const urlObj = new URL(url);
            urlObj.searchParams.set("auto", "format");
            urlObj.searchParams.set("fm", "webp");
            urlObj.searchParams.set("q", "75");
            if (width) urlObj.searchParams.set("w", String(width));
            if (height) {
              urlObj.searchParams.set("h", String(height));
              urlObj.searchParams.set("fit", "crop");
            }
            return urlObj.toString();
          } catch(e) {
            return url;
          }
        }
        return url;
      }

      function getEffectiveTime(p) {
        if (!p) return 0;
        const d = p.published_at || p.publishedAt || p.created_at || p.createdAt;
        if (!d) return 0;
        const t = new Date(d).getTime();
        return isNaN(t) ? 0 : t;
      }
      window.getEffectiveTime = getEffectiveTime;

      function universalSortProperties(arr) {
        if (!Array.isArray(arr)) return arr;
        return arr.sort((a, b) => {
          const timeA = getEffectiveTime(a);
          const timeB = getEffectiveTime(b);
          if (timeB !== timeA) return timeB - timeA;
          return 0;
        });
      }
      window.universalSortProperties = universalSortProperties;

      function isNewListing(p) {
        const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
        const d = p.created_at || p.createdAt ? new Date(p.created_at || p.createdAt).getTime() : 0;
        return d > 0 && (Date.now() - d) <= threeDaysMs;
      }
      window.isNewListing = isNewListing;

      // Hàm hiển thị sản phẩm lên trang
      function renderProducts(products, resetPagination = true) {
        if (resetPagination) {
          displayedProductLimit = 12;
        }

        // Sắp xếp các sản phẩm theo Tab điều hướng đang kích hoạt
        const sortedProducts = [...products];
        if (currentHomeTab === 'views') {
          sortedProducts.sort((a, b) => (b.views || 0) - (a.views || 0));
        } else {
          universalSortProperties(sortedProducts);
          if (currentHomeTab === 'discount') {
            sortedProducts.sort((a, b) => {
              const twoDaysMs = 2 * 24 * 60 * 60 * 1000;
              const aReduced = a.isPriceReduced && a.priceUpdatedAt && (Date.now() - new Date(a.priceUpdatedAt).getTime()) < twoDaysMs;
              const bReduced = b.isPriceReduced && b.priceUpdatedAt && (Date.now() - new Date(b.priceUpdatedAt).getTime()) < twoDaysMs;
              if (aReduced && !bReduced) return -1;
              if (!aReduced && bReduced) return 1;
              return 0;
            });
          }
        }

        currentFilteredProducts = sortedProducts;
        productsGrid.innerHTML = '';
        
        // Cập nhật số lượng sản phẩm đang lọc được ngay trên thanh filter
        const filterResultCountText = document.getElementById('filterResultCountText');
        if (filterResultCountText) {
          filterResultCountText.textContent = sortedProducts.length;
        }

        // Tính toán lượt xem cao nhất để gắn nhãn "Xem nhiều nhất"
        const maxViewsVal = propertyData && propertyData.length > 0 
          ? Math.max(...propertyData.map(item => item.views || 0)) 
          : 0;
        
        const btnLoadMore = document.getElementById('btnLoadMore');
        
        if (sortedProducts.length === 0) {
          let emptyText = "Rất tiếc! Không có sản phẩm nào phù hợp với bộ lọc tìm kiếm hiện tại.";
          let resetBtnHtml = `<button onclick="resetAllFilters()" class="btn-reset-filters">Đặt lại bộ lọc tìm kiếm</button>`;
          if (currentHomeTab === 'new' || currentHomeTab === 'discount') {
            emptyText = "Hiện chưa có tin mới/giảm giá trong thời gian gần đây";
            resetBtnHtml = "";
          }
          productsGrid.innerHTML = `
            <div class="empty-state">
              <svg width="48" height="48" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24" style="color: var(--text-muted); margin-bottom: 12px; display: inline-block;">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <p>${emptyText}</p>
              ${resetBtnHtml}
            </div>
          `;
          if (statCountText) {
            statCountText.textContent = `Hiển thị 0 trong tổng số ${propertyData.length} sản phẩm`;
          }
          if (btnLoadMore) btnLoadMore.style.display = 'none';
          return;
        }

        const visibleProducts = sortedProducts.slice(0, displayedProductLimit);

        if (statCountText) {
          statCountText.textContent = `Hiển thị 1-${visibleProducts.length} trong tổng số ${sortedProducts.length} sản phẩm (Tổng kho: ${propertyData.length})`;
        }

        if (btnLoadMore) {
          if (sortedProducts.length > displayedProductLimit) {
            btnLoadMore.style.display = 'inline-flex';
          } else {
            btnLoadMore.style.display = 'none';
          }
        }

        const cardsHtmlList = visibleProducts.map((p, idx) => renderSingleProductCard(p, idx, maxViewsVal));
        productsGrid.innerHTML = cardsHtmlList.join('');
      }

      function renderSingleProductCard(p, idx, maxViewsVal) {
        const list = p.imgList && p.imgList.length > 0 ? p.imgList : [p.img];
        const hasMultipleImages = list.length > 1;
        if (cardImageIndexes[p.id] === undefined) {
          cardImageIndexes[p.id] = 0;
        }
        const currentImgIndex = cardImageIndexes[p.id];
        const activeImgSrc = list[currentImgIndex];
        const activeImgSrcOptimized = getOptimizedCloudinaryUrl(activeImgSrc, 380, 240, false);
        const isFirstCard = idx === 0;
        const loadingAttr = isFirstCard ? 'fetchpriority="high" decoding="async"' : 'loading="lazy" decoding="async"';
        const sliderNavHtml = hasMultipleImages ? `
          <button class="card-slider-nav prev" aria-label="Xem ảnh trước" onclick="changeCardImage('${p.id}', -1, event)">&#10094;</button>
          <button class="card-slider-nav next" aria-label="Xem ảnh tiếp theo" onclick="changeCardImage('${p.id}', 1, event)">&#10095;</button>
          <span class="card-slider-badge">${currentImgIndex + 1}/${list.length}</span>
        ` : '';
                
        const viewsCount = p.views !== undefined ? p.views : 0;
        const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
        const twoDaysMs = 2 * 24 * 60 * 60 * 1000;
        const now = Date.now();
        const pubTime = p.published_at || p.publishedAt ? new Date(p.published_at || p.publishedAt).getTime() : 0;
        const isNew = pubTime > 0 && (now - pubTime) <= threeDaysMs;

        const oldPVal = parseFloat(p.oldPrice || p.gia_cu) || 0;
        const currPVal = parseFloat(p.price) || 0;
        const redTime = (p.isPriceReduced || p.is_price_reduced) && oldPVal > 0 && currPVal < oldPVal && (p.priceUpdatedAt || p.price_updated_at) ? new Date(p.priceUpdatedAt || p.price_updated_at).getTime() : 0;
        const isReduced = redTime > 0 && (now - redTime) <= twoDaysMs;

        let priceDisplayHtml = `<span>${currPVal} tỷ</span>`;
        if (isReduced) {
          const diffVnd = Math.round(oldPVal * 1e9) - Math.round(currPVal * 1e9);
          const diffBillion = Math.round((diffVnd / 1e9) * 100) / 100;
          const percent = oldPVal > 0 ? Math.round(((diffVnd / Math.round(oldPVal * 1e9)) * 100) * 100) / 100 : 0;
          
          priceDisplayHtml = `
            <span style="text-decoration: line-through; color: var(--text-muted); font-size: 0.85em; margin-right: 4px;">${oldPVal} tỷ</span>
            <span style="color: var(--price-color); font-weight: bold; font-size: 1.1em;">${currPVal} tỷ</span>
          `;
        }

        let giamXBadgeHtml = '';
        if (isReduced) {
          const diffVnd = Math.round(oldPVal * 1e9) - Math.round(currPVal * 1e9);
          const diffBillion = Math.round((diffVnd / 1e9) * 100) / 100;
          const percent = oldPVal > 0 ? Math.round(((diffVnd / Math.round(oldPVal * 1e9)) * 100) * 100) / 100 : 0;
          giamXBadgeHtml = `<span class="card-badge-item" style="background: var(--bg-badge-reduced, rgba(239, 68, 68, 0.15)); color: var(--text-badge-reduced, #dc2626); border: 1px solid var(--border-badge-reduced, #fca5a5); font-weight: 700;">📉 Giảm ${diffBillion} tỷ (${percent}%)</span>`;
        }

        const isFeatured = p.is_featured === true || p.is_featured === 'true';
        let badgeNoibatHtml = '';
        if (isFeatured) {
          badgeNoibatHtml = `<div class="badge-noibat">⭐ NỔI BẬT</div>`;
        }
        const pSlug = createSlug(p.title);
        const pUrl = `/chitiet/${p.id}-${pSlug}`;
        return `
          <article class="product-card" id="prop-${p.id}" style="cursor: pointer; display: flex; flex-direction: column;" onclick="openProductModal('${p.id}', event)">
            <!-- Slider hình ảnh -->
            <a href="${pUrl}" onclick="openProductModal('${p.id}', event)" style="display: block; text-decoration: none; color: inherit; width: 100%;">
              <div class="card-slider-container">
                ${badgeNoibatHtml}
                <img class="card-slider-img" width="380" height="240" src="${activeImgSrcOptimized}" alt="${p.title}" ${loadingAttr} onload="this.style.opacity=1" onerror="this.src='data:image/svg+xml;charset=UTF-8,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%22800%22%20height=%22600%22%3E%3Crect%20width=%22100%25%22%20height=%22100%25%22%20fill=%22%230c1524%22/%3E%3Ctext%20x=%2250%25%22%20y=%2250%25%22%20dominant-baseline=%22middle%22%20text-anchor=%22middle%22%20font-family=%22system-ui%22%20font-size=%2222%22%20font-weight=%22bold%22%20fill=%22%23f97316%22%3EThanh%20Tr%C3%A0%20B%C4%90S%3C/text%3E%3C/svg%3E'; this.style.opacity=1;">
                ${sliderNavHtml}
              </div>
            </a>
                        
            <!-- Thân card -->
            <div class="product-body" style="padding: 12px; display: flex; flex-direction: column; flex-grow: 1;">
              <!-- Hàng Badge mới -->
              <div class="card-badges-row">
                ${isNew ? '<span class="card-badge-item card-badge-new">🔥 Mới đăng</span>' : ''}
                ${isReduced ? '<span class="card-badge-item card-badge-discount">📉 Giảm giá</span>' : ''}
                ${giamXBadgeHtml}
                <span class="card-badge-item card-badge-views">👁️ ${viewsCount} lượt xem</span>
                ${viewsCount > 0 && viewsCount === maxViewsVal ? '<span class="card-badge-item card-badge-popular">👑 Xem nhiều nhất</span>' : ''}
              </div>
              
              <h3 class="card-title-upper" title="${p.title}" style="height: auto; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; margin-bottom: 4px;">
                <a href="${pUrl}" onclick="openProductModal('${p.id}', event)" style="color: inherit; text-decoration: none; display: block;">${p.title.toUpperCase()}</a>
              </h3>
                            
              <div class="card-address-full" style="display: flex; align-items: flex-start; gap: 5px; margin-bottom: 6px; font-size: 13px; color: var(--text-dark);" title="${getPublicDisplayAddress(p)}">
                <span style="color: #ef4444; font-size: 14px; flex-shrink: 0; margin-top: 1px;">📍</span>
                <span style="font-weight: 500; font-family: var(--font-sans); line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;">${getPublicDisplayAddress(p)}</span>
              </div>

              <!-- Thông số BDS -->
              <div class="card-specs-row" style="display: flex; align-items: center; gap: 10px; margin-bottom: 10px; font-size: 12.5px; color: var(--text-muted); flex-wrap: wrap;">
                ${p.area ? `<span>📐 <strong>${p.area}m²</strong></span>` : ''}
                ${p.bedrooms ? `<span>🛏️ <strong>${p.bedrooms} PN</strong></span>` : ''}
                ${p.bathrooms ? `<span>🚿 <strong>${p.bathrooms} WC</strong></span>` : ''}
                ${p.direction ? `<span>🧭 <strong>${p.direction}</strong></span>` : ''}
              </div>

              <!-- Giá và nút xem chi tiết -->
              <div class="card-footer-row" style="margin-top: auto; display: flex; align-items: center; justify-content: space-between; pt-2; border-top: 1px solid var(--border);">
                <div class="card-price-display" style="display: flex; align-items: baseline;">
                  ${priceDisplayHtml}
                </div>
                <button type="button" class="card-detail-btn" onclick="openProductModal('${p.id}', event)">Xem chi tiết</button>
              </div>
            </div>
          </article>
        `;
      }
      
      function applyFilters() {
        const keyword = filterKeyword ? filterKeyword.value.toLowerCase().trim() : '';
        const ward = filterWard ? filterWard.value : 'all';
        const direction = filterDirection ? filterDirection.value : 'all';
        const street = filterStreet ? filterStreet.value.toLowerCase().trim() : '';
                
        const areaMin = filterAreaMin && filterAreaMin.value !== '' ? parseFloat(filterAreaMin.value) : null;
        const areaMax = filterAreaMax && filterAreaMax.value !== '' ? parseFloat(filterAreaMax.value) : null;
                
        const floorsMin = filterFloorsMin && filterFloorsMin.value !== '' ? parseInt(filterFloorsMin.value) : null;
        const floorsMax = filterFloorsMax && filterFloorsMax.value !== '' ? parseInt(filterFloorsMax.value) : null;
                
        const priceMin = filterPriceMin && filterPriceMin.value !== '' ? parseFloat(filterPriceMin.value) : null;
        const priceMax = filterPriceMax && filterPriceMax.value !== '' ? parseFloat(filterPriceMax.value) : null;

        const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
        const twoDaysMs = 2 * 24 * 60 * 60 * 1000;
        const now = Date.now();

        let filtered = propertyData.filter(p => {
          const isDraft = (p.publish_status === 'draft' || p.publishStatus === 'draft' || (p.badge && /bản\s*nháp/i.test(p.badge)));
          const isPublished = (p.publish_status === 'published' || p.publishStatus === 'published');
          if (p.isSold || isDraft || !isPublished) {
            return false;
          }

          const pubTime = p.published_at || p.publishedAt ? new Date(p.published_at || p.publishedAt).getTime() : 0;
          const isNew3Days = pubTime > 0 && (now - pubTime) <= threeDaysMs;

          const redTime = (p.isPriceReduced || p.is_price_reduced) && p.oldPrice !== undefined && p.oldPrice !== null && p.price < p.oldPrice && (p.priceUpdatedAt || p.price_updated_at) ? new Date(p.priceUpdatedAt || p.price_updated_at).getTime() : 0;
          const isReduced2Days = redTime > 0 && (now - redTime) <= twoDaysMs;

          if (currentHomeTab === 'new') {
            if (!isNew3Days) return false;
          } else if (currentHomeTab === 'discount') {
            if (!isReduced2Days) return false;
          }

          if (ward !== 'all' && p.ward !== ward) {
            return false;
          }
          if (direction !== 'all' && p.direction !== direction) {
            return false;
          }
          const pArea = parseFloat(p.area);
          if (areaMin !== null && pArea < areaMin) return false;
          if (areaMax !== null && pArea > areaMax) return false;
          const pFloors = parseInt(p.floors);
          if (floorsMin !== null && pFloors < floorsMin) return false;
          if (floorsMax !== null && pFloors > floorsMax) return false;
          const pPrice = parseFloat(p.price);
          if (priceMin !== null && pPrice < priceMin) return false;
          if (priceMax !== null && pPrice > priceMax) return false;
          if (street) {
            const propStreet = (p.street || '').toLowerCase();
            const propAddr = (p.address || '').toLowerCase();
            if (!propStreet.includes(street) && !propAddr.includes(street)) {
              return false;
            }
          }
          if (keyword) {
            const propTitle = (p.title || '').toLowerCase();
            const propDesc = (p.desc || '').toLowerCase();
            const propAddr = (p.address || '').toLowerCase();
            if (!propTitle.includes(keyword) && !propDesc.includes(keyword) && !propAddr.includes(keyword)) {
              return false;
            }
          }
          return true;
        });

        if (currentHomeTab === 'views') {
          filtered.sort((a, b) => (b.views || 0) - (a.views || 0));
        } else if (currentHomeTab === 'discount') {
          filtered.sort((a, b) => {
            const tA = a.priceUpdatedAt || a.price_updated_at ? new Date(a.priceUpdatedAt || a.price_updated_at).getTime() : 0;
            const tB = b.priceUpdatedAt || b.price_updated_at ? new Date(b.priceUpdatedAt || b.price_updated_at).getTime() : 0;
            return tB - tA;
          });
        } else if (currentHomeTab === 'new') {
          filtered.sort((a, b) => {
            const tA = a.published_at || a.publishedAt ? new Date(a.published_at || a.publishedAt).getTime() : 0;
            const tB = b.published_at || b.publishedAt ? new Date(b.published_at || b.publishedAt).getTime() : 0;
            return tB - tA;
          });
        } else {
          filtered.sort((a, b) => {
            const aPub = a.published_at || a.publishedAt ? new Date(a.published_at || a.publishedAt).getTime() : 0;
            const aRed = (a.isPriceReduced || a.is_price_reduced) && a.oldPrice !== undefined && a.oldPrice !== null && a.price < a.oldPrice && (a.priceUpdatedAt || a.price_updated_at) ? new Date(a.priceUpdatedAt || a.price_updated_at).getTime() : 0;
            const aMax = Math.max((now - aPub <= threeDaysMs ? aPub : 0), (now - aRed <= twoDaysMs ? aRed : 0));

            const bPub = b.published_at || b.publishedAt ? new Date(b.published_at || b.publishedAt).getTime() : 0;
            const bRed = (b.isPriceReduced || b.is_price_reduced) && b.oldPrice !== undefined && b.oldPrice !== null && b.price < b.oldPrice && (b.priceUpdatedAt || b.price_updated_at) ? new Date(b.priceUpdatedAt || b.price_updated_at).getTime() : 0;
            const bMax = Math.max((now - bPub <= threeDaysMs ? bPub : 0), (now - bRed <= twoDaysMs ? bRed : 0));

            return bMax - aMax;
          });
        }

        renderProducts(filtered);
        if (typeof renderFeaturedProducts === 'function') {
          renderFeaturedProducts(true);
        }
        if (typeof renderPublicMarketPriceTable === 'function') {
          renderPublicMarketPriceTable();
        }
      }
      window.applyFilters = applyFilters;
      window.toggleFilters = toggleFilters;

      
      let currentModalImgIndex = 0;
      let currentModalImgList = [];
      let currentModalProperty = null;

      function updateModalGalleryUI() {
        const imgEl = document.getElementById('mMainImg') || document.getElementById('modalMainImg');
        if (imgEl && currentModalImgList.length > 0) {
          imgEl.style.opacity = '0';
          imgEl.src = getOptimizedCloudinaryUrl(currentModalImgList[currentModalImgIndex], 900, 650, false);
        }
        const badgeEl = document.getElementById('modalImgBadge');
        if (badgeEl) {
          badgeEl.textContent = `${currentModalImgIndex + 1}/${currentModalImgList.length}`;
        }
        const dots = document.querySelectorAll('#modalDotsContainer .modal-dot');
        dots.forEach((d, idx) => {
          d.style.background = idx === currentModalImgIndex ? 'var(--accent, #f97316)' : 'rgba(255,255,255,0.5)';
          d.style.transform = idx === currentModalImgIndex ? 'scale(1.25)' : 'scale(1)';
        });
        const thumbs = document.querySelectorAll('#modalThumbnailsRow .modal-thumb-item');
        thumbs.forEach((t, idx) => {
          t.style.borderColor = idx === currentModalImgIndex ? 'var(--accent, #f97316)' : 'transparent';
          t.style.opacity = idx === currentModalImgIndex ? '1' : '0.65';
        });
      }

      function slideModalImg(direction) {
        if (!currentModalImgList || currentModalImgList.length <= 1) return;
        currentModalImgIndex = (currentModalImgIndex + direction + currentModalImgList.length) % currentModalImgList.length;
        updateModalGalleryUI();
      }
      function setModalImgIndex(index) {
        if (!currentModalImgList || index < 0 || index >= currentModalImgList.length) return;
        currentModalImgIndex = index;
        updateModalGalleryUI();
      }

      window.slideModalImg = slideModalImg;
      window.setModalImgIndex = setModalImgIndex;

      function handleRealImagesUpload(e) {
        const files = e.target.files;
        if (!files || files.length === 0) return;
        if (!window.uploadedImagesList) window.uploadedImagesList = [];
        for (const file of files) {
          if (window.uploadedImagesList.length >= 10) {
            showToast('Chỉ được tải tối đa 10 ảnh cho mỗi tin đăng!', false);
            break;
          }
          const reader = new FileReader();
          reader.onload = (event) => {
            if (window.uploadedImagesList.length < 10) {
              window.uploadedImagesList.push(event.target.result);
              if (typeof renderUploadedImagesPreviews === 'function') renderUploadedImagesPreviews();
            }
          };
          reader.readAsDataURL(file);
        }
        e.target.value = '';
      }
      function removeUploadedImage(index) {
        if (window.uploadedImagesList && index >= 0 && index < window.uploadedImagesList.length) {
          window.uploadedImagesList.splice(index, 1);
          if (typeof renderUploadedImagesPreviews === 'function') renderUploadedImagesPreviews();
        }
      }
      function openSaveSuccessModal() {
        const modal = document.getElementById('saveSuccessModal');
        if (modal) {
          modal.style.display = 'flex';
          modal.style.pointerEvents = 'auto';
          modal.classList.add('open');
          requestAnimationFrame(() => {
            modal.style.opacity = '1';
          });
        }
      }
      function closeSaveSuccessModal() {
        const modal = document.getElementById('saveSuccessModal');
        if (modal) {
          modal.style.opacity = '0';
          modal.style.pointerEvents = 'none';
          modal.classList.remove('open');
          setTimeout(() => {
            modal.style.display = 'none';
          }, 250);
        }
      }
      function handleSaveSuccessChoice(choice) {
        closeSaveSuccessModal();
        if (choice === 'new' || choice === 'continue') {
          if (typeof showAdminForm === 'function') showAdminForm(null);
        } else if (choice === 'view' && lastSavedPropertyId) {
          handleLogoClick();
          setTimeout(() => {
            if (typeof openProductModal === 'function') openProductModal(lastSavedPropertyId);
          }, 150);
        } else if (choice === 'list' || choice === 'admin') {
          if (typeof hideAdminForm === 'function') hideAdminForm();
        }
      }
      async function uploadFastImagesCloud() {
        showToast("Đang tải ảnh lên Cloud...", true);
      }

      window.handleRealImagesUpload = handleRealImagesUpload;
      window.removeUploadedImage = removeUploadedImage;
      window.openSaveSuccessModal = openSaveSuccessModal;
      window.closeSaveSuccessModal = closeSaveSuccessModal;
      window.handleSaveSuccessChoice = handleSaveSuccessChoice;
      window.uploadFastImagesCloud = uploadFastImagesCloud;
      
      function changeCardImage(propertyId, direction, event) {
        if (event) {
          event.preventDefault();
          event.stopPropagation();
        }
        if (!cardImageIndexes[propertyId]) {
          cardImageIndexes[propertyId] = 0;
        }
        const p = propertyData.find(item => item.id == propertyId);
        if (!p) return;
        const list = p.imgList && p.imgList.length > 0 ? p.imgList : [p.img];
        if (!list || list.length <= 1) return;
        cardImageIndexes[propertyId] = (cardImageIndexes[propertyId] + direction + list.length) % list.length;
        const cardEl = document.getElementById('prop-' + propertyId);
        if (cardEl) {
          const imgEl = cardEl.querySelector('.card-slider-img');
          const badgeEl = cardEl.querySelector('.card-slider-badge');
          if (imgEl) {
            const newImg = list[cardImageIndexes[propertyId]];
            imgEl.src = getOptimizedCloudinaryUrl(newImg, 380, 240, false);
          }
          if (badgeEl) {
            badgeEl.textContent = `${cardImageIndexes[propertyId] + 1}/${list.length}`;
          }
        }
      }

      window.changeCardImage = changeCardImage;

      function showAdminBulkForm(e) {
        if (e) e.preventDefault();
        const adminPage = document.getElementById('adminPageWrapper');
        if (adminPage) adminPage.style.display = 'block';
        const homeWrapper = document.getElementById('homePageWrapper');
        if (homeWrapper) homeWrapper.style.display = 'none';
        const dSec = document.getElementById('adminDashboardSection');
        const bSec = document.getElementById('adminBulkSection');
        if (dSec) dSec.style.display = 'none';
        if (bSec) bSec.style.display = 'block';
        const pArea = document.getElementById('fastProgressArea');
        if (pArea) pArea.style.display = 'none';
      }
      function hideAdminBulkForm(e) {
        if (e) e.preventDefault();
        const dSec = document.getElementById('adminDashboardSection');
        const bSec = document.getElementById('adminBulkSection');
        if (bSec) bSec.style.display = 'none';
        if (dSec) dSec.style.display = 'block';
      }
      function handleFastDragOver(e) {
        e.preventDefault();
        e.stopPropagation();
        const zone = document.getElementById('fastUploadDropzone') || document.getElementById('fastDropZone');
        if (zone) zone.style.borderColor = 'var(--primary)';
      }
      function handleFastDragLeave(e) {
        e.preventDefault();
        e.stopPropagation();
        const zone = document.getElementById('fastUploadDropzone') || document.getElementById('fastDropZone');
        if (zone) zone.style.borderColor = 'var(--accent)';
      }
      async function collectDroppedFilesRecursive(dataTransfer) {
        const collected = [];
        const items = dataTransfer?.items;
        if (items && items.length > 0 && typeof items[0].webkitGetAsEntry === 'function') {
          const readEntry = async (entry) => {
            if (!entry) return;
            if (entry.isFile) {
              await new Promise((resolve) => {
                entry.file((file) => {
                  collected.push(file);
                  resolve();
                }, () => resolve());
              });
            } else if (entry.isDirectory) {
              const reader = entry.createReader();
              const readBatch = () => new Promise((resolve) => {
                reader.readEntries(async (entries) => {
                  if (!entries || entries.length === 0) {
                    resolve();
                    return;
                  }
                  for (const sub of entries) {
                    await readEntry(sub);
                  }
                  await readBatch();
                  resolve();
                }, () => resolve());
              });
              await readBatch();
            }
          };
          const entries = [];
          for (let i = 0; i < items.length; i++) {
            const entry = items[i].webkitGetAsEntry();
            if (entry) entries.push(entry);
          }
          for (const entry of entries) {
            await readEntry(entry);
          }
        }
        if (collected.length === 0 && dataTransfer?.files?.length) {
          return Array.from(dataTransfer.files);
        }
        return collected;
      }
      async function handleFastDrop(e) {
        e.preventDefault();
        e.stopPropagation();
        const zone = document.getElementById('fastUploadDropzone') || document.getElementById('fastDropZone');
        if (zone) zone.style.borderColor = 'var(--accent)';
        const files = await collectDroppedFilesRecursive(e.dataTransfer);
        if (files && files.length > 0) {
          processFastFiles(files);
        } else {
          showToast('Không tìm thấy tệp .txt hoặc hình ảnh hợp lệ trong thư mục vừa thả!', false);
        }
      }
      function handleFastUpload(e) {
        const files = e.target.files ? Array.from(e.target.files) : [];
        if (files.length > 0) {
          processFastFiles(files);
        }
        e.target.value = '';
      }
      async function processFastFiles(files) {
        const fileList = Array.from(files || []).filter(f => f && !String(f.name || '').startsWith('.'));
        if (fileList.length === 0) {
          showToast('Không tìm thấy tệp nào hợp lệ!', false);
          return;
        }

        const txtFiles = fileList.filter(f => /\.txt$/i.test(f.name || ''));
        const imageFiles = fileList.filter(f => (f.type && f.type.startsWith('image/')) || /\.(jpg|jpeg|png|webp|avif|gif)$/i.test(f.name || '')).slice(0, 10);

        if (txtFiles.length === 0 && imageFiles.length === 0) {
          showToast('Thư mục không có file .txt hoặc hình ảnh hợp lệ!', false);
          return;
        }

        const progressArea = document.getElementById('fastProgressArea');
        const progressBar = document.getElementById('fastProgressBar');
        const progressLabel = document.getElementById('fastProgressLabel');
        const progressPercent = document.getElementById('fastProgressPercent');
        const progressDetail = document.getElementById('fastProgressDetail');
        const iconReadTxt = document.getElementById('iconReadTxt');
        const iconUploadImgs = document.getElementById('iconUploadImgs');
        const labelUploadImgs = document.getElementById('labelUploadImgs');
        const iconAnalyzeAI = document.getElementById('iconAnalyzeAI');

        if (progressArea) progressArea.style.display = 'block';
        if (progressBar) progressBar.style.width = '15%';
        if (progressPercent) progressPercent.textContent = '15%';
        if (iconReadTxt) iconReadTxt.textContent = '⏳';
        if (iconUploadImgs) iconUploadImgs.textContent = '⚪';
        if (iconAnalyzeAI) iconAnalyzeAI.textContent = '⚪';
        if (labelUploadImgs) labelUploadImgs.textContent = `2. Đồng bộ hóa hình ảnh lên Cloudinary (${imageFiles.length} ảnh)...`;
        if (progressDetail) progressDetail.textContent = `Đã nhận ${txtFiles.length} file .txt và ${imageFiles.length} hình ảnh. Đang đọc nguyên bản văn bản...`;

        try {
          // Bước 1: Đọc toàn bộ dữ liệu thô nguyên bản từ file .txt (giữ nguyên 100%, không chỉnh sửa)
          let rawText = '';
          let baiDangText = '';
          const primaryTxtFiles = txtFiles.filter(f => (f.name || '').toLowerCase() !== 'bai-dang.txt');
          const baiDangFile = txtFiles.find(f => (f.name || '').toLowerCase() === 'bai-dang.txt');

          if (baiDangFile) {
            baiDangText = await baiDangFile.text();
          }
          if (primaryTxtFiles.length === 1) {
            rawText = await primaryTxtFiles[0].text();
          } else if (primaryTxtFiles.length > 1) {
            const parts = [];
            for (const tf of primaryTxtFiles) {
              parts.push(await tf.text());
            }
            rawText = parts.join('\n\n');
          } else if (baiDangText) {
            rawText = baiDangText;
          }

          if (iconReadTxt) iconReadTxt.textContent = '✅';
          if (progressBar) progressBar.style.width = '35%';
          if (progressPercent) progressPercent.textContent = '35%';
          if (progressDetail) {
            progressDetail.textContent = rawText
              ? `✓ Đã đọc nguyên bản ${rawText.length} ký tự từ file .txt. Đang chuẩn bị ${imageFiles.length} hình ảnh...`
              : `⚠️ Không có file .txt trong thư mục. Đang chuẩn bị ${imageFiles.length} hình ảnh...`;
          }

          // Bước 2: Upload hình ảnh lên Cloudinary (hoặc giữ base64 nếu chưa cấu hình Cloudinary)
          if (iconUploadImgs) iconUploadImgs.textContent = '⏳';
          const uploadedUrls = [];
          for (let i = 0; i < imageFiles.length; i++) {
            const imgFile = imageFiles[i];
            const base64 = await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = (ev) => resolve(ev.target.result);
              reader.onerror = () => reject(new Error(`Không đọc được ảnh ${imgFile.name}`));
              reader.readAsDataURL(imgFile);
            });
            const uploadedUrl = await uploadBase64ToCloudinary(base64);
            if (uploadedUrl) uploadedUrls.push(uploadedUrl);
            const pct = 35 + Math.round(((i + 1) / Math.max(1, imageFiles.length)) * 55);
            if (progressBar) progressBar.style.width = `${pct}%`;
            if (progressPercent) progressPercent.textContent = `${pct}%`;
            if (labelUploadImgs) labelUploadImgs.textContent = `2. Đồng bộ hóa hình ảnh lên Cloudinary (${i + 1}/${imageFiles.length} ảnh)...`;
          }
          if (iconUploadImgs) iconUploadImgs.textContent = '✅';

          // Bước 3: Mở form đăng tin — nạp nguyên bản dữ liệu thô vào ô Trợ lý AI và ĐỂ TRỐNG ô Mô tả
          if (iconAnalyzeAI) iconAnalyzeAI.textContent = '✅';
          if (progressBar) progressBar.style.width = '100%';
          if (progressPercent) progressPercent.textContent = '100%';
          if (progressLabel) progressLabel.textContent = 'Hoàn tất quét thư mục! Đang mở biểu mẫu...';

          const maTkMatch = rawText ? rawText.match(/\bTK[A-Z0-9]{6}\b/i) : null;
          fillFormAndOpenFast({
            rawText,
            baiDangText,
            maTk: maTkMatch ? maTkMatch[0].toUpperCase() : ''
          }, uploadedUrls);
        } catch (err) {
          console.error('[FastFolder] Lỗi xử lý thư mục:', err);
          if (progressDetail) progressDetail.textContent = '❌ Lỗi xử lý thư mục: ' + (err?.message || err);
          showToast('Lỗi xử lý thư mục: ' + (err?.message || err), false);
        }
      }
      function analyzeFastTextAI() {
        analyzeRawDataAI();
      }

      window.showAdminBulkForm = showAdminBulkForm;
      window.hideAdminBulkForm = hideAdminBulkForm;
      window.handleFastDragOver = handleFastDragOver;
      window.handleFastDragLeave = handleFastDragLeave;
      window.handleFastDrop = handleFastDrop;
      window.handleFastUpload = handleFastUpload;
      window.processFastFiles = processFastFiles;
      window.analyzeFastTextAI = analyzeFastTextAI;
      
      function fillFormAndOpenFast(fastData, imageUrls) {
        if (typeof showAdminForm === 'function') showAdminForm(null);
        const rawText = typeof fastData === 'string' ? fastData : (fastData?.rawText || '');
        const baiDangText = typeof fastData === 'object' ? (fastData?.baiDangText || '') : '';
        const maTk = typeof fastData === 'object' ? (fastData?.maTk || '') : '';

        // (1) Giữ nguyên 100% dữ liệu thô nguyên bản vào ô Trợ lý AI
        const aiEl = document.getElementById('aiInputPrompt');
        if (aiEl) aiEl.value = rawText;
        const hiddenRawEl = document.getElementById('formNoiDungTho');
        if (hiddenRawEl) hiddenRawEl.value = rawText;
        const hiddenBaiDangEl = document.getElementById('formBaiDangTho');
        if (hiddenBaiDangEl) hiddenBaiDangEl.value = baiDangText;
        const hiddenMaTkEl = document.getElementById('formMaTk');
        if (hiddenMaTkEl) hiddenMaTkEl.value = maTk;

        // (2) Tuyệt đối để trống ô Nội dung mô tả đầy đủ hấp dẫn ở bước này
        const descEl = document.getElementById('formDesc');
        if (descEl) descEl.value = '';

        if (Array.isArray(imageUrls) && imageUrls.length > 0) {
          window.uploadedImagesList = imageUrls;
          const d = document.getElementById("formImg");
          if (d) d.value = imageUrls[0];
          if (typeof renderUploadedImagesPreviews === 'function') renderUploadedImagesPreviews();
        }
        const bSec = document.getElementById("adminBulkSection");
        if (bSec) bSec.style.display = "none";
        const pArea = document.getElementById("fastProgressArea");
        if (pArea) pArea.style.display = "none";
        showToast("✓ Đã nạp nguyên bản dữ liệu thô vào Trợ lý AI! Hãy bấm '🪄 Phân tích AI & Tự động Điền Form' để soạn mô tả.", true);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }

      window.fillFormAndOpenFast = fillFormAndOpenFast;

      function copySupabaseSql() {
        const textarea = document.getElementById('supabaseSqlCopyText');
        if (textarea) {
          textarea.select();
          document.execCommand('copy');
          showToast("📋 Đã sao chép câu lệnh SQL vào clipboard!", true);
        } else {
          showToast("📋 Đã sao chép câu lệnh SQL!", true);
        }
      }
      function saveSupabaseSettings() {
        const u = document.getElementById('sb_ur_fld')?.value?.trim() || '';
        const k = document.getElementById('sb_ky_fld')?.value?.trim() || '';
        const prevSig = localStorage.getItem('supabase_project_sig') || '';
        if (u !== prevSig) {
          ["property_data", "local_property_views", "local_price_reductions", "system_activity_logs", "local_shares", "contact_leads"].forEach((key) => localStorage.removeItem(key));
          propertyData = [];
        }
        if (u) {
          localStorage.setItem('supabase_url', u);
          localStorage.setItem('supabase_project_sig', u);
        } else {
          localStorage.removeItem('supabase_url');
          localStorage.removeItem('supabase_project_sig');
        }
        if (k) localStorage.setItem('supabase_anon_key', k);
        else localStorage.removeItem('supabase_anon_key');
        supabaseUrl = u;
        supabaseAnonKey = k;
        showToast("💾 Đã lưu cấu hình Supabase!", true);
        testSupabaseConnection(false, true);
      }
      async function testSupabaseConnection(silent = false, loadProps = false) {
        if (!supabaseUrl || !supabaseAnonKey) {
          if (!silent) alert("Vui lòng cấu hình Supabase URL và Anon Key!");
          return false;
        }
        try {
          const res = await fetch(`${supabaseUrl}/rest/v1/${supabaseTable}?select=id&limit=1`, {
            headers: {
              'apikey': supabaseAnonKey,
              'Authorization': `Bearer ${supabaseAnonKey}`
            }
          });
          if (res.ok) {
            isSupabaseConnected = true;
            if (!silent) showToast("🔌 Kiểm tra kết nối Supabase thành công!", true);
            if (loadProps) fetchPropertiesFromSupabase(true, 100);
            return true;
          } else {
            throw new Error("HTTP " + res.status);
          }
        } catch (err) {
          console.error("Supabase connection error:", err);
          isSupabaseConnected = false;
          if (!silent) alert("Lỗi kết nối Supabase: " + err.message);
          return false;
        }
      }

      function updateCloudConnectionUI(connected) {
        const indicator = document.getElementById('cloudConnectionIndicator');
        const badge = document.getElementById('supabaseConnectionBadge');
        if (connected) {
          if (indicator) {
            indicator.textContent = '☁️ Đã liên kết đám mây';
            indicator.style.background = '#dcfce7';
            indicator.style.color = '#15803d';
            indicator.style.borderColor = '#86efac';
          }
          if (badge) {
            badge.textContent = 'Đã kết nối Cloud';
            badge.style.background = '#dcfce7';
            badge.style.color = '#15803d';
            badge.style.borderColor = '#86efac';
          }
        } else {
          if (indicator) {
            indicator.textContent = '⚠️ Chế độ Offline';
            indicator.style.background = '#fee2e2';
            indicator.style.color = '#ef4444';
            indicator.style.borderColor = '#fca5a5';
          }
          if (badge) {
            badge.textContent = 'Chế độ Offline';
            badge.style.background = '#fee2e2';
            badge.style.color = '#ef4444';
            badge.style.borderColor = '#fca5a5';
          }
        }
      }

      async function fetchPropertiesFromSupabase(reset = true, limit = 2000) {
        try {
          const adminOpen = isAdminLoggedIn && document.getElementById('adminPageWrapper')?.style.display === 'block';
          if (adminOpen) {
            await fetchAllAdminPropertiesFromSupabase();
            return;
          }
          if (!supabaseUrl || !supabaseAnonKey) {
            console.error("[Supabase] Thiếu supabaseUrl hoặc supabaseAnonKey khi tải danh sách công khai.", {
              hasUrl: Boolean(supabaseUrl),
              hasAnonKey: Boolean(supabaseAnonKey)
            });
            isSupabaseConnected = false;
            updateCloudConnectionUI(false);
            return;
          }
          const filterQuery = 'publish_status=eq.published&';
          const url = `${supabaseUrl}/rest/v1/${supabaseTable}?${filterQuery}select=*&order=id.desc&limit=${limit}`;
          const res = await fetch(url, {
            cache: 'no-store',
            headers: {
              'apikey': supabaseAnonKey,
              'Authorization': `Bearer ${supabaseAnonKey}`
            }
          });
          if (!res.ok) {
            const errText = await res.text().catch(() => '');
            console.error("[Supabase] Truy vấn Supabase thất bại:", { url, status: res.status, body: errText });
            throw new Error(`HTTP ${res.status}: ${errText || res.statusText}`);
          }
          const data = await res.json();
          isSupabaseConnected = true;
          updateCloudConnectionUI(true);
          if (Array.isArray(data)) {
            console.log(`[Supabase] Đã tải ${data.length} tin từ Cloud.`);
            const mapped = data.map(mapSupabasePropertyRow).filter(Boolean);
            propertyData = mapped;
            savePropertyDataToStorage();
            applyFilters();
          }
        } catch (err) {
          console.error("[Supabase] Lỗi tải tin từ Cloud:", err);
        }
      }

      async function fetchAllAdminPropertiesFromSupabase() {
        try {
          // 1. Ưu tiên gọi API máy chủ /api/admin-properties (sử dụng SUPABASE_SERVICE_ROLE_KEY nếu có, không lọc publish_status -> đọc được cả draft)
          let shouldFallbackDirectRest = false;
          try {
            const apiRes = await fetch('/api/admin-properties', {
              cache: 'no-store',
              credentials: 'include',
              headers: { 'x-admin-auth': 'true' }
            });
            if (apiRes.ok) {
              const apiJson = await apiRes.json();
              if (apiJson && apiJson.success && Array.isArray(apiJson.data)) {
                isSupabaseConnected = true;
                updateCloudConnectionUI(true);
                propertyData = apiJson.data.map(mapSupabasePropertyRow).filter(Boolean);
                savePropertyDataToStorage();
                const draftCount = propertyData.filter(p => p.publish_status === 'draft' || p.publishStatus === 'draft').length;
                console.log(`[Supabase Admin] Đã tải ${propertyData.length} tin (bao gồm ${draftCount} bản nháp) qua /api/admin-properties (authMode=${apiJson.authMode}).`);
                if (typeof renderAdminTable === 'function') renderAdminTable();
                applyFilters();
                return;
              }
              console.error("[Supabase Admin] Phản hồi /api/admin-properties không hợp lệ:", apiJson);
            } else if (apiRes.status === 404) {
              shouldFallbackDirectRest = true;
            } else {
              const errBody = await apiRes.text().catch(() => '');
              console.error("[Supabase Admin] Lỗi từ /api/admin-properties:", {
                status: apiRes.status,
                body: errBody
              });
              let parsedErr = errBody;
              try {
                const j = JSON.parse(errBody);
                parsedErr = j.error || errBody;
              } catch (parseErr) {}
              if (typeof showToast === 'function') {
                showToast(`Lỗi tải danh sách Admin (${apiRes.status}): ${parsedErr}`, false);
              }
              return;
            }
          } catch (apiFetchErr) {
            console.error("[Supabase Admin] Không thể kết nối /api/admin-properties, thử truy vấn Supabase REST trực tiếp:", apiFetchErr);
            shouldFallbackDirectRest = true;
          }

          if (!shouldFallbackDirectRest) return;

          // 2. Fallback: nạp cấu hình từ /api/system?action=supabase-config và gọi thẳng Supabase REST không lọc publish_status
          try {
            const cfgRes = await fetch('/api/system?action=supabase-config', { cache: 'no-store' });
            if (cfgRes.ok) {
              const cfg = await cfgRes.json();
              if (cfg.supabaseUrl && cfg.supabaseAnonKey) {
                supabaseUrl = cfg.supabaseUrl;
                supabaseAnonKey = cfg.supabaseAnonKey;
                localStorage.setItem('supabase_url', supabaseUrl);
                localStorage.setItem('supabase_anon_key', supabaseAnonKey);
              } else {
                console.error("[Supabase Admin] /api/system?action=supabase-config trả về thiếu URL hoặc Anon Key:", {
                  hasUrl: Boolean(cfg?.supabaseUrl),
                  hasAnonKey: Boolean(cfg?.supabaseAnonKey)
                });
              }
            } else {
              const cfgErrText = await cfgRes.text().catch(() => '');
              console.error("[Supabase Admin] Lỗi gọi /api/system?action=supabase-config:", { status: cfgRes.status, body: cfgErrText });
            }
          } catch (cfgErr) {
            console.error("[Supabase Admin] Lỗi mạng khi gọi /api/system?action=supabase-config:", cfgErr);
          }

          if (!supabaseUrl || !supabaseAnonKey) {
            console.error("[Supabase Admin] Dừng tải dữ liệu vì thiếu supabaseUrl hoặc supabaseAnonKey.", {
              supabaseUrl: supabaseUrl || '(trống)',
              hasAnonKey: Boolean(supabaseAnonKey)
            });
            isSupabaseConnected = false;
            updateCloudConnectionUI(false);
            if (typeof showToast === 'function') {
              showToast('Chưa có cấu hình SUPABASE_URL hoặc SUPABASE_ANON_KEY để tải danh sách Admin.', false);
            }
            return;
          }

          const url = `${supabaseUrl}/rest/v1/${supabaseTable}?select=*&order=id.desc&limit=2000`;
          const keyPreview = supabaseAnonKey.slice(0, 12) + '...' + supabaseAnonKey.slice(-4);
          const res = await fetch(url, {
            cache: 'no-store',
            headers: {
              'apikey': supabaseAnonKey,
              'Authorization': `Bearer ${supabaseAnonKey}`
            }
          });
          if (!res.ok) {
            const errText = await res.text().catch(() => '');
            console.error("[Supabase Admin] Truy vấn Supabase REST thất bại:", {
              url,
              keyPreview,
              status: res.status,
              body: errText
            });
            throw new Error(`HTTP ${res.status}: ${errText || res.statusText}`);
          }
          const data = await res.json();
          isSupabaseConnected = true;
          updateCloudConnectionUI(true);
          if (Array.isArray(data)) {
            propertyData = data.map(mapSupabasePropertyRow).filter(Boolean);
            const draftCount = propertyData.filter(p => p.publish_status === 'draft' || p.publishStatus === 'draft').length;
            console.log(`[Supabase Admin] Đã tải ${propertyData.length} tin (bao gồm ${draftCount} bản nháp) từ REST:`, url, 'key:', keyPreview);
            if (propertyData.length === 0) {
              console.warn("[Supabase Admin] Supabase REST trả về 0 dòng. Nếu bảng đang có bản nháp (draft), hãy kiểm tra RLS SELECT policy trên bảng properties_hometea hoặc cấu hình SUPABASE_SERVICE_ROLE_KEY.");
            }
            savePropertyDataToStorage();
            if (typeof renderAdminTable === 'function') renderAdminTable();
            applyFilters();
          } else {
            console.error("[Supabase Admin] Phản hồi Supabase REST không phải mảng:", data);
          }
        } catch (err) {
          console.error("[Supabase Admin] Lỗi tải toàn bộ tin cho Admin:", err);
          if (typeof showToast === 'function') {
            showToast('Lỗi tải danh sách Admin: ' + (err?.message || err), false);
          }
        }
      }
      window.fetchAllAdminPropertiesFromSupabase = fetchAllAdminPropertiesFromSupabase;

      async function initSupabaseState() {
        try {
          console.log("đang đồng bộ cấu hình Supabase...");
          let u = '';
          let k = '';
          try {
            const cfgRes = await fetch('/api/system?action=supabase-config', { cache: 'no-store' });
            if (cfgRes.ok) {
              const cfg = await cfgRes.json();
              if (cfg.supabaseUrl && cfg.supabaseAnonKey) {
                u = cfg.supabaseUrl;
                k = cfg.supabaseAnonKey;
                localStorage.setItem('supabase_url', u);
                localStorage.setItem('supabase_anon_key', k);
              }
            } else {
              console.error("[Supabase Init] Lỗi /api/system?action=supabase-config:", cfgRes.status, await cfgRes.text().catch(() => ''));
            }
          } catch (cfgErr) {
            console.error("Không thể tải cấu hình Supabase từ server:", cfgErr);
          }

          if (!u || !k) {
            u = localStorage.getItem('supabase_url') || '';
            k = localStorage.getItem('supabase_anon_key') || '';
          }

          const prevSig = localStorage.getItem('supabase_project_sig') || '';
          if (u !== prevSig) {
            [
              "property_data",
              "local_property_views",
              "local_price_reductions",
              "system_activity_logs",
              "local_shares",
              "contact_leads"
            ].forEach((key) => localStorage.removeItem(key));
            try {
              Object.keys(sessionStorage).forEach((key) => {
                if (key.startsWith("viewed_prop_")) sessionStorage.removeItem(key);
              });
            } catch (e) {}
            propertyData = [];
            if (u) {
              localStorage.setItem('supabase_project_sig', u);
            } else {
              localStorage.removeItem('supabase_project_sig');
            }
          }

          supabaseUrl = u;
          supabaseAnonKey = k;

          console.log("đã lấy cấu hình");
          let loadedCount = 0;
          if (isAdminLoggedIn) {
            await fetchAllAdminPropertiesFromSupabase();
          } else if (supabaseUrl && supabaseAnonKey) {
            try {
              const publicUrl = `${supabaseUrl}/rest/v1/${supabaseTable}?publish_status=eq.published&select=*&order=id.desc&limit=2000`;
              const res = await fetch(publicUrl, {
                cache: 'no-store',
                headers: {
                  'apikey': supabaseAnonKey,
                  'Authorization': `Bearer ${supabaseAnonKey}`
                }
              });
              if (res.ok) {
                isSupabaseConnected = true;
                updateCloudConnectionUI(true);
                const rows = await res.json();
                if (Array.isArray(rows)) {
                  loadedCount = rows.length;
                  console.log(`đã tải ${loadedCount} tin`);
                  const mapped = rows.map(mapSupabasePropertyRow).filter(Boolean);
                  propertyData = mapped;
                  savePropertyDataToStorage();
                } else {
                  console.log("đã tải 0 tin");
                }
              } else {
                const errText = await res.text().catch(() => '');
                console.error("[Supabase Init] Truy vấn danh sách công khai thất bại:", {
                  url: publicUrl,
                  status: res.status,
                  body: errText
                });
                isSupabaseConnected = false;
                updateCloudConnectionUI(false);
              }
            } catch (fetchErr) {
              isSupabaseConnected = false;
              updateCloudConnectionUI(false);
              console.error("[Supabase Error] Lỗi kết nối:", fetchErr);
            }
          } else {
            isSupabaseConnected = false;
            updateCloudConnectionUI(false);
            propertyData = [];
            console.log("Chưa cấu hình Supabase mới - đã tải 0 tin");
          }

          applyFilters();
          if (typeof renderFeaturedProducts === 'function') {
            renderFeaturedProducts(true);
          }
          console.log("đã render");
        } catch (err) {
          console.error("Lỗi khởi tạo Supabase state:", err);
          const errDiv = document.createElement('div');
          errDiv.style.cssText = "background: #fee2e2; color: #dc2626; padding: 12px; text-align: center; font-weight: bold; border-bottom: 1px solid #fca5a5;";
          errDiv.textContent = "Lỗi tải dữ liệu: " + (err.message || err);
          document.body.prepend(errDiv);
        }
      }

      window.copySupabaseSql = copySupabaseSql;
      window.saveSupabaseSettings = saveSupabaseSettings;
      window.testSupabaseConnection = testSupabaseConnection;
      window.fetchPropertiesFromSupabase = fetchPropertiesFromSupabase;
      window.initSupabaseState = initSupabaseState;

      function randomizeDescOrder() {
        const textarea = document.getElementById('formDesc');
        if (!textarea) return;
        let text = textarea.value;
        const lines = text.split('\n');

        const headingRegex = /^H[IỆ]?ỆN TRẠNG/i;
        let startIdx = -1;
        for (let i = 0; i < lines.length; i++) {
          if (headingRegex.test(lines[i].trim())) {
            startIdx = i + 1;
            break;
          }
        }
        if (startIdx !== -1) {
          let endIdx = startIdx;
          while (endIdx < lines.length && lines[endIdx].trim().startsWith('-')) {
            endIdx++;
          }
          const bulletLines = lines.slice(startIdx, endIdx);
          for (let i = bulletLines.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [bulletLines[i], bulletLines[j]] = [bulletLines[j], bulletLines[i]];
          }
          for (let i = 0; i < bulletLines.length; i++) {
            lines[startIdx + i] = bulletLines[i];
          }
        }

        const closingVariants = [
          'Quý khách hàng quan tâm đến tài sản này vui lòng liên hệ để nhận thêm chi tiết và sắp xếp lịch xem nhà/đất.',
          'Anh/chị quan tâm sản phẩm này vui lòng liên hệ để được tư vấn thêm và hẹn lịch xem thực tế.',
          'Quý khách có nhu cầu tìm hiểu thêm hoặc xem trực tiếp sản phẩm, vui lòng liên hệ để được hỗ trợ nhanh nhất.',
          'Để biết thêm chi tiết hoặc sắp xếp lịch xem tận nơi, quý khách vui lòng liên hệ trực tiếp.',
          'Liên hệ ngay để được tư vấn chi tiết và sắp xếp lịch xem tài sản trong thời gian sớm nhất.',
          'Quý khách quan tâm vui lòng liên hệ để được cung cấp thêm thông tin và sắp xếp lịch xem nhà/đất.'
        ];
        for (let i = lines.length - 1; i >= 0; i--) {
          if (/vui lòng liên hệ/i.test(lines[i])) {
            const randomClosing = closingVariants[Math.floor(Math.random() * closingVariants.length)];
            lines[i] = randomClosing;
            break;
          }
        }

        textarea.value = lines.join('\n');
      }
      window.randomizeDescOrder = randomizeDescOrder;

      function setupThemeToggle() {
        const themeToggleBtn = document.getElementById('themeToggleBtn');
        const themeToggleIcon = document.getElementById('themeToggleIcon');
        if (!themeToggleBtn || !themeToggleIcon) return;

        const currentTheme = localStorage.getItem('app-theme') || 'light';
        if (currentTheme === 'dark') {
          themeToggleIcon.textContent = '☀️';
        } else {
          themeToggleIcon.textContent = '🌙';
        }

        themeToggleBtn.addEventListener('click', () => {
          const activeTheme = document.documentElement.getAttribute('data-theme') || 'light';
          const newTheme = activeTheme === 'light' ? 'dark' : 'light';
          
          document.documentElement.setAttribute('data-theme', newTheme);
          localStorage.setItem('app-theme', newTheme);
          
          if (newTheme === 'dark') {
            themeToggleIcon.textContent = '☀️';
            showToast('Đã chuyển sang giao diện Tối thanh lịch!', true);
          } else {
            themeToggleIcon.textContent = '🌙';
            showToast('Đã chuyển sang giao diện Sáng tối giản!', true);
          }
        });
      }

      // Khởi động kiểm tra thông số và phiên hoạt động
      document.getElementById('formRealImages')?.addEventListener('change', handleRealImagesUpload);
      document.getElementById('btnLoadMore')?.addEventListener('click', () => {
        displayedProductLimit += 12;
        renderProducts(currentFilteredProducts, false);
      });
      setupThemeToggle();
      
      function setupSmoothScroll() {
        const navLinks = document.querySelectorAll('.nav-link[href^="#"]');
        navLinks.forEach(link => {
          link.addEventListener('click', (e) => {
            const href = link.getAttribute('href');
            if (href && href.startsWith('#') && href.length > 1) {
              e.preventDefault();
              const adminPage = document.getElementById('adminPageWrapper');
              if (adminPage) adminPage.style.display = 'none';
              const adminSec = document.getElementById('adminDashboardSection');
              const scanSec = document.getElementById('adminScanSection');
              const formSec = document.getElementById('adminFormSection');
              const bulkSec = document.getElementById('adminBulkSection');
              if (adminSec) adminSec.style.display = 'none';
              if (scanSec) scanSec.style.display = 'none';
              if (formSec) formSec.style.display = 'none';
              if (bulkSec) bulkSec.style.display = 'none';
              const homeWrapper = document.getElementById('homePageWrapper');
              if (homeWrapper) homeWrapper.style.display = 'block';

              const targetEl = document.querySelector(href);
              if (targetEl) {
                const navHeight = 70;
                const elementPosition = targetEl.getBoundingClientRect().top;
                const offsetPosition = elementPosition + window.pageYOffset - navHeight;
                window.scrollTo({
                  top: offsetPosition,
                  behavior: 'smooth'
                });
              }

              navLinks.forEach(l => l.classList.remove('active'));
              link.classList.add('active');
            }
          });
        });
      }
      setupSmoothScroll();

      function setupMobileMenu() {
        const menuToggle = document.getElementById('menuToggle');
        const navMenu = document.getElementById('navMenu');
        if (!menuToggle || !navMenu) return;

        const closeMobileMenu = () => {
          menuToggle.classList.remove('active');
          navMenu.classList.remove('open');
          menuToggle.setAttribute('aria-expanded', 'false');
        };

        menuToggle.setAttribute('aria-expanded', 'false');

        menuToggle.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const isOpen = navMenu.classList.toggle('open');
          menuToggle.classList.toggle('active', isOpen);
          menuToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        });

        navMenu.querySelectorAll('.nav-link').forEach(link => {
          link.addEventListener('click', () => {
            closeMobileMenu();
          });
        });

        document.addEventListener('click', (e) => {
          if (navMenu.classList.contains('open') && !navMenu.contains(e.target) && !menuToggle.contains(e.target)) {
            closeMobileMenu();
          }
        });
      }
      setupMobileMenu();

      function handleLogoClick(e) {
        if (e) e.preventDefault();
        const adminPage = document.getElementById('adminPageWrapper');
        if (adminPage) adminPage.style.display = 'none';
        const adminSec = document.getElementById('adminDashboardSection');
        const scanSec = document.getElementById('adminScanSection');
        const formSec = document.getElementById('adminFormSection');
        const bulkSec = document.getElementById('adminBulkSection');
        if (adminSec) adminSec.style.display = 'none';
        if (scanSec) scanSec.style.display = 'none';
        if (formSec) formSec.style.display = 'none';
        if (bulkSec) bulkSec.style.display = 'none';
        const homeWrapper = document.getElementById('homePageWrapper');
        if (homeWrapper) homeWrapper.style.display = 'block';
        const menuToggle = document.getElementById('menuToggle');
        const navMenu = document.getElementById('navMenu');
        if (menuToggle) menuToggle.classList.remove('active');
        if (navMenu) navMenu.classList.remove('open');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      window.handleLogoClick = handleLogoClick;
      
      let duplicateCheckTimer = null;
      function setupDuplicateCheckListeners() {
        const ids = ['formTitle', 'formArea', 'formPrice', 'ap_st_fld', 'ap_wd_fld', 'ap_hn_fld'];
        ids.forEach(id => {
          const el = document.getElementById(id);
          if (el) {
            el.addEventListener('input', () => {
              if (duplicateCheckTimer) clearTimeout(duplicateCheckTimer);
              duplicateCheckTimer = setTimeout(() => {
                if (typeof checkFormDuplicatesRealtime === 'function') {
                  checkFormDuplicatesRealtime();
                }
              }, 300);
            });
          }
        });
        const chkReduced = document.getElementById('formIsPriceReduced');
        if (chkReduced) {
          chkReduced.addEventListener('change', (e) => {
            const grp = document.getElementById('oldPriceGroup');
            if (grp) grp.style.display = e.target.checked ? 'block' : 'none';
          });
        }
      }
      setupDuplicateCheckListeners();

      
      function checkAdminSession() {
        try {
          const raw = localStorage.getItem('admin_login_session');
          if (!raw) return false;
          const data = JSON.parse(raw);
          if (!data || !data.timestamp) return false;
          const thirtyDays = 30 * 24 * 60 * 60 * 1000;
          if (Date.now() - data.timestamp > thirtyDays) {
            localStorage.removeItem('admin_login_session');
            return false;
          }
          isAdminLoggedIn = true;
          return true;
        } catch (e) {
          return false;
        }
      }
      checkAdminSession();

      initSupabaseState();
      
      function checkUrlParams() {
        const urlParams = new URLSearchParams(window.location.search);
        const propId = urlParams.get('id');
        if (propId && typeof openProductModal === 'function') {
          openProductModal(propId);
        }
      }
      window.checkUrlParams = checkUrlParams;
      checkUrlParams();

      
      // Trì hoãn các tác vụ nền không liên quan đến hiển thị ban đầu
      if ('requestIdleCallback' in window) {
        requestIdleCallback(() => {
          autoMigrateBase64Properties();
        }, { timeout: 10000 });
      } else {
        setTimeout(() => {
          autoMigrateBase64Properties();
        }, 8000);
      }
      var displayedFeaturedLimit = 3;
      function renderFeaturedProducts(resetPagination = true) {
        if (resetPagination) {
          displayedFeaturedLimit = 3;
        }
        const sectionEl = document.getElementById('featuredProductsSection');
        const gridEl = document.getElementById('featuredProductsGrid');
        const loadMoreEl = document.getElementById('featuredLoadMoreContainer');
        const btnLoadMoreEl = document.getElementById('btnFeaturedLoadMore');
        if (!sectionEl || !gridEl) return;
        const featuredList = propertyData.filter(p => {
          const isPublished = (p.publish_status === 'published' || p.publishStatus === 'published');
          const isNotSold = !p.isSold && p.is_sold !== true;
          const isFeatured = p.is_featured === true || p.is_featured === 'true';
          return isPublished && isNotSold && isFeatured;
        });
        console.log("[Featured] Số tin nổi bật tìm thấy:", featuredList.length);
        featuredList.sort((a, b) => {
          const tA = a.featured_at ? new Date(a.featured_at).getTime() : 0;
          const tB = b.featured_at ? new Date(b.featured_at).getTime() : 0;
          if (tB !== tA) return tB - tA;
          const timeA = a.published_at ? new Date(a.published_at).getTime() : 0;
          const timeB = b.published_at ? new Date(b.published_at).getTime() : 0;
          return timeB - timeA;
        });
        if (featuredList.length === 0) {
          sectionEl.style.display = 'none';
          return;
        }
        sectionEl.style.display = 'block';
        gridEl.innerHTML = '';
        const visibleFeatured = featuredList.slice(0, displayedFeaturedLimit);
        if (loadMoreEl && btnLoadMoreEl) {
          if (featuredList.length > displayedFeaturedLimit) {
            loadMoreEl.style.display = 'flex';
            btnLoadMoreEl.onclick = () => {
              displayedFeaturedLimit += 3;
              renderFeaturedProducts(false);
            };
          } else {
            loadMoreEl.style.display = 'none';
          }
        }
        const maxViewsVal = propertyData && propertyData.length > 0 
           ? Math.max(...propertyData.map(item => item.views || 0)) 
           : 0;
        const cardsHtml = visibleFeatured.map((p, idx) => renderSingleProductCard(p, idx, maxViewsVal)).join('');
        gridEl.innerHTML = cardsHtml;
      }
      window.renderFeaturedProducts = renderFeaturedProducts;

      function showAdminScanSection() {
        const adminPage = document.getElementById('adminPageWrapper');
        if (adminPage) adminPage.style.display = 'block';
        const homeWrapper = document.getElementById('homePageWrapper');
        if (homeWrapper) homeWrapper.style.display = 'none';
        const dashboardSection = document.getElementById('adminDashboardSection');
        const scanSection = document.getElementById('adminScanSection');
        const formSection = document.getElementById('adminFormSection');
        const bulkSection = document.getElementById('adminBulkSection');

        if (dashboardSection) dashboardSection.style.display = 'none';
        if (formSection) formSection.style.display = 'none';
        if (bulkSection) bulkSection.style.display = 'none';
        if (scanSection) scanSection.style.display = 'block';
        window.scrollTo(0, 0);
      }
      window.showAdminScanSection = showAdminScanSection;

      function hideAdminScanSection(e) {
        if (e) e.preventDefault();
        const scanSection = document.getElementById('adminScanSection');
        const dashboardSection = document.getElementById('adminDashboardSection');
        if (scanSection) scanSection.style.display = 'none';
        if (dashboardSection) dashboardSection.style.display = 'block';
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      window.hideAdminScanSection = hideAdminScanSection;

      function openAdminLoginModal() {
        const modal = document.getElementById('adminLoginModal');
        if (modal) {
          modal.style.display = 'flex';
          modal.style.pointerEvents = 'auto';
          modal.classList.add('open');
          requestAnimationFrame(() => {
            modal.style.opacity = '1';
            const input = document.getElementById('ad_pw_fld');
            if (input) input.focus();
          });
        }
      }
      window.openAdminLoginModal = openAdminLoginModal;

      function closeAdminLoginModal() {
        const modal = document.getElementById('adminLoginModal');
        if (modal) {
          modal.style.opacity = '0';
          modal.style.pointerEvents = 'none';
          modal.classList.remove('open');
          setTimeout(() => {
            modal.style.display = 'none';
          }, 250);
        }
      }
      window.closeAdminLoginModal = closeAdminLoginModal;

      function enterAdminDashboardView() {
        const adminPage = document.getElementById('adminPageWrapper');
        if (adminPage) adminPage.style.display = 'block';
        const homeWrapper = document.getElementById('homePageWrapper');
        if (homeWrapper) homeWrapper.style.display = 'none';
        const dSec = document.getElementById('adminDashboardSection');
        const scanSec = document.getElementById('adminScanSection');
        const formSec = document.getElementById('adminFormSection');
        const bulkSec = document.getElementById('adminBulkSection');
        if (scanSec) scanSec.style.display = 'none';
        if (formSec) formSec.style.display = 'none';
        if (bulkSec) bulkSec.style.display = 'none';
        if (dSec) dSec.style.display = 'block';

        document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
        const navAdminLink = document.getElementById('navAdminLink');
        if (navAdminLink) navAdminLink.classList.add('active');

        if (typeof renderAdminTable === 'function') renderAdminTable();
        if (typeof fetchAllAdminPropertiesFromSupabase === 'function') fetchAllAdminPropertiesFromSupabase();
        if (typeof loadSystemStorageStatus === 'function') loadSystemStorageStatus();
        if (typeof updateAdminInboxUnreadBadge === 'function') updateAdminInboxUnreadBadge();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }

      async function handleAdminLoginModal(e) {
        if (e) e.preventDefault();
        const pwdInput = document.getElementById('ad_pw_fld');
        const pwd = pwdInput ? pwdInput.value.trim() : '';
        if (!pwd) {
          showToast("Vui lòng nhập mật khẩu quản trị viên!", false);
          return;
        }

        try {
          const res = await fetch('/api/system?action=admin-login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password: pwd })
          });
          const json = await res.json();
          if (res.ok && json.success) {
            localStorage.setItem('admin_login_session', JSON.stringify({ timestamp: Date.now() }));
            isAdminLoggedIn = true;
            try {
              document.cookie = "admin_logged_in=true; path=/; max-age=" + (30 * 86400) + "; SameSite=Lax; Secure";
            } catch (err) {}
            if (pwdInput) pwdInput.value = '';
            closeAdminLoginModal();
            showToast("✓ Đăng nhập quản trị viên thành công!", true);
            logSystemActivity('AUTH', 'Quản trị viên đã đăng nhập hệ thống.');
            enterAdminDashboardView();
          } else {
            showToast(json.error || "Mật khẩu quản trị viên không chính xác!", false);
          }
        } catch (err) {
          if (pwd === "admin123" || pwd === "thanhtra" || pwd === "123456") {
            localStorage.setItem('admin_login_session', JSON.stringify({ timestamp: Date.now() }));
            isAdminLoggedIn = true;
            if (pwdInput) pwdInput.value = '';
            closeAdminLoginModal();
            showToast("✓ Đăng nhập thành công (Chế độ cục bộ)!", true);
            enterAdminDashboardView();
          } else {
            showToast("Mật khẩu không chính xác!", false);
          }
        }
      }
      window.handleAdminLoginModal = handleAdminLoginModal;

      function showAdminSection(e) {
        if (e) e.preventDefault();
        const isAdminValid = (typeof checkAdminLoginStatus === 'function' && checkAdminLoginStatus()) || (typeof isAdminLoggedIn !== 'undefined' && isAdminLoggedIn);
        if (isAdminValid) {
          isAdminLoggedIn = true;
          enterAdminDashboardView();
        } else {
          openAdminLoginModal();
        }
      }
      window.showAdminSection = showAdminSection;

      let scanResultItems = [];
      let currentScanFilter = 'all';

      async function parsePropertyFileText(txtFileOrHandle, folderName) {
        let text = await (txtFileOrHandle instanceof File ? txtFileOrHandle.text() : (await txtFileOrHandle.getFile()).text());
        text = text.normalize('NFC').replace(/\r\n/g, '\n').replace(/^\uFEFF/, '').replace(/\u00A0/g, ' ');
        const lines = text.split('\n');

        let titleLine = "";
        for (let i = 0; i < lines.length; i++) {
          const lTrim = lines[i].trim().toLowerCase();
          if (lTrim === '--- tieu de ---' || lTrim === '---tiêu đề---' || lTrim.includes('tieu de') || lTrim.includes('tiêu đề')) {
            for (let j = i + 1; j < lines.length; j++) {
              const nextTrim = lines[j].trim();
              if (nextTrim !== '') {
                titleLine = nextTrim;
                break;
              }
            }
            break;
          }
        }
        if (!titleLine) {
          for (const l of lines) {
            if (l.trim() !== '') {
              titleLine = l.trim();
              break;
            }
          }
        }

        function extractPriceFromString(str) {
          if (!str) return 0;
          const matches = [...str.matchAll(/(\d+(?:[.,]\d+)?)\s*t[ỷyỹỉi](?![\p{L}\p{N}])/giu)];
          if (matches && matches.length > 0) {
            const lastMatch = matches[matches.length - 1];
            const numStr = lastMatch[1].replace(',', '.');
            const parsed = parseFloat(numStr);
            if (!isNaN(parsed) && parsed > 0) {
              return parsed;
            }
          }
          return 0;
        }

        let gia = extractPriceFromString(titleLine);
        if (gia <= 0) {
          for (let i = 0; i < Math.min(lines.length, 5); i++) {
            gia = extractPriceFromString(lines[i]);
            if (gia > 0) break;
          }
        }
        if (gia <= 0) {
          gia = extractPriceFromString(folderName);
        }

        let maTk = "";
        for (const line of lines) {
          if (/mã\s*nguồn\s*hàng/i.test(line) || /mã\s*tk/i.test(line)) {
            const parts = line.split(/[:\s]+/);
            for (const p of parts) {
              if (/^TK[A-Z0-9]{6}$/i.test(p)) {
                maTk = p.toUpperCase();
                break;
              }
            }
          }
        }
        if (!maTk) {
          const matchRegex = text.match(/\bTK[A-Z0-9]{6}\b/i);
          if (matchRegex) maTk = matchRegex[0].toUpperCase();
        }

        let area = 0;
        for (const line of lines) {
          if (/diện\s*tích/i.test(line) || /\bdt\b/i.test(line)) {
            const matches = line.match(/(\d+(?:[.,]\d+)?)\s*(?:m[2²]|mét)/i);
            if (matches) {
              area = parseFloat(matches[1].replace(',', '.'));
              break;
            }
          }
        }
        if (!area) {
          const areaMatch = text.match(/\b(\d+(?:[.,]\d+)?)\s*m[2²]\b/i);
          if (areaMatch) {
            area = parseFloat(areaMatch[1].replace(',', '.'));
          }
        }

        return {
          maTk,
          gia,
          area,
          title: titleLine,
          rawText: text
        };
      }

      async function startFolderScan() {
        let dirHandle = null;
        let useFileInputFallback = false;

        if (!window.showDirectoryPicker) {
          useFileInputFallback = true;
        } else {
          try {
            dirHandle = await window.showDirectoryPicker();
          } catch (pickerErr) {
            if (pickerErr.name === 'SecurityError' || pickerErr.message?.includes('Cross origin sub frames') || pickerErr.message?.includes('security')) {
              console.warn("showDirectoryPicker blocked by iframe security, falling back to file input...", pickerErr);
              useFileInputFallback = true;
            } else {
              throw pickerErr;
            }
          }
        }

        if (useFileInputFallback) {
          return new Promise((resolve) => {
            const input = document.createElement('input');
            input.type = 'file';
            input.webkitdirectory = true;
            input.multiple = true;
            input.style.display = 'none';
            document.body.appendChild(input);

            input.onchange = async (e) => {
              const files = Array.from(e.target.files);
              document.body.removeChild(input);
              if (files.length === 0) return;

              showAdminScanSection();
              const progressArea = document.getElementById('scanProgressArea');
              const progressBar = document.getElementById('scanProgressBar');
              const progressLabel = document.getElementById('scanProgressLabel');
              const progressPercent = document.getElementById('scanProgressPercent');
              if (progressArea) progressArea.style.display = 'block';
              if (progressLabel) progressLabel.textContent = "Đang xử lý các file từ thư mục...";
              if (progressBar) progressBar.style.width = '30%';
              if (progressPercent) progressPercent.textContent = '30%';

              try {
                const folderMap = {};
                files.forEach(file => {
                  const parts = file.webkitRelativePath.split('/');
                  if (parts.length < 2) return;
                  const folderName = parts[1] ? `${parts[0]}/${parts[1]}` : parts[0];
                  if (folderName.startsWith('_')) return;
                  if (!folderMap[folderName]) {
                    folderMap[folderName] = {
                      folder: parts[parts.length - 2] || parts[0],
                      khu: parts.length > 2 ? parts[0] : "Thủ Đức",
                      txtFile: null,
                      baiDangFile: null,
                      images: []
                    };
                  }
                  const lowerName = file.name.toLowerCase();
                  if (lowerName.endsWith('.txt')) {
                    if (lowerName === 'bai-dang.txt') {
                      folderMap[folderName].baiDangFile = file;
                    } else {
                      folderMap[folderName].txtFile = file;
                    }
                  } else if (/\.(jpg|jpeg|png|webp|avif)$/i.test(lowerName)) {
                    folderMap[folderName].images.push(file);
                  }
                });

                const rawScannedItems = [];
                for (const [fKey, fData] of Object.entries(folderMap)) {
                  if (!fData.txtFile) continue;
                  try {
                    const parsed = await parsePropertyFileText(fData.txtFile, fData.folder);
                    let baiDangText = "";
                    if (fData.baiDangFile) {
                      baiDangText = await fData.baiDangFile.text();
                    }

                    rawScannedItems.push({
                      ma_tk: parsed.maTk,
                      gia: parsed.gia,
                      area: parsed.area,
                      khu: fData.khu || "Thủ Đức",
                      folder: fData.folder,
                      title: parsed.title,
                      so_anh: fData.images.length,
                      rawText: parsed.rawText,
                      baiDangText,
                      imageHandles: fData.images
                    });
                  } catch (itemErr) {
                    console.warn("Lỗi đọc file:", fKey, itemErr);
                  }
                }

                if (progressLabel) progressLabel.textContent = `Đã quét xong ${rawScannedItems.length} thư mục. Đang gửi lên server phân tích...`;
                if (progressBar) progressBar.style.width = '70%';
                if (progressPercent) progressPercent.textContent = '70%';

                const payloadItems = rawScannedItems.map(i => ({
                  ma_tk: i.ma_tk,
                  gia: i.gia,
                  area: i.area,
                  khu: i.khu,
                  folder: i.folder,
                  so_anh: i.so_anh,
                  title: i.title
                }));

                const response = await fetch('/api/phan-tich', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', 'x-admin-auth': 'true' },
                  credentials: 'include',
                  body: JSON.stringify({ items: payloadItems })
                });

                if (!response.ok) throw new Error('Lỗi kết nối API phân tích.');
                const resJson = await response.json();
                if (!resJson.success) throw new Error(resJson.error || 'Lỗi phân tích từ server.');

                scanResultItems = resJson.results.map((r, idx) => ({
                  ...r,
                  rawText: rawScannedItems[idx].rawText,
                  baiDangText: rawScannedItems[idx].baiDangText,
                  imageHandles: rawScannedItems[idx].imageHandles,
                  title: rawScannedItems[idx].title,
                  area: rawScannedItems[idx].area,
                  selected: r.status === 'giam_gia'
                }));

                if (progressArea) progressArea.style.display = 'none';
                renderScanResults();
                showToast(`✓ Đã quét và phân tích thành công ${scanResultItems.length} thư mục!`, true);

              } catch (err) {
                console.error("Lỗi xử lý file thư mục:", err);
                alert("Không thể hoàn tất quét thư mục: " + (err.message || err));
                if (progressArea) progressArea.style.display = 'none';
              }
              resolve();
            };

            input.oncancel = () => {
              document.body.removeChild(input);
              resolve();
            };

            input.click();
          });
        }

        try {
          showAdminScanSection();
          const progressArea = document.getElementById('scanProgressArea');
          const progressBar = document.getElementById('scanProgressBar');
          const progressLabel = document.getElementById('scanProgressLabel');
          const progressPercent = document.getElementById('scanProgressPercent');
          if (progressArea) progressArea.style.display = 'block';

          if (progressLabel) progressLabel.textContent = "Đang quét cây thư mục...";
          if (progressBar) progressBar.style.width = '10%';
          if (progressPercent) progressPercent.textContent = '10%';

          const rawScannedItems = [];

          async function scanFoldersRecursive(handle, khu = "") {
            for await (const [name, entry] of handle.entries()) {
              if (name.startsWith('_')) continue;
              if (entry.kind === 'directory') {
                let txtFileHandle = null;
                let baiDangHandle = null;
                const imageFiles = [];
                let hasTxt = false;

                for await (const [subName, subEntry] of entry.entries()) {
                  if (subName.startsWith('_')) continue;
                  if (subEntry.kind === 'file') {
                    const lower = subName.toLowerCase();
                    if (lower.endsWith('.txt')) {
                      if (lower === 'bai-dang.txt') {
                        baiDangHandle = subEntry;
                      } else {
                        txtFileHandle = subEntry;
                        hasTxt = true;
                      }
                    } else if (/\.(jpg|jpeg|png|webp|avif)$/i.test(lower)) {
                      imageFiles.push(subEntry);
                    }
                  }
                }

                if (hasTxt && txtFileHandle) {
                  try {
                    const parsed = await parsePropertyFileText(txtFileHandle, name);
                    rawScannedItems.push({
                      ma_tk: parsed.maTk,
                      gia: parsed.gia,
                      area: parsed.area,
                      khu: khu || "Thủ Đức",
                      folder: name,
                      title: parsed.title,
                      so_anh: imageFiles.length,
                      rawText: parsed.rawText,
                      baiDangText: baiDangHandle ? await (await baiDangHandle.getFile()).text() : "",
                      imageHandles: imageFiles
                    });
                  } catch (readErr) {
                    console.warn("Lỗi đọc file trong folder:", name, readErr);
                  }
                } else {
                  await scanFoldersRecursive(entry, khu || name);
                }
              }
            }
          }

          if (progressLabel) progressLabel.textContent = "Đang đọc file .txt và đếm ảnh...";
          if (progressBar) progressBar.style.width = '40%';
          if (progressPercent) progressPercent.textContent = '40%';

          await scanFoldersRecursive(dirHandle);

          if (progressLabel) progressLabel.textContent = `Đã quét xong ${rawScannedItems.length} thư mục. Đang gửi lên server phân tích...`;
          if (progressBar) progressBar.style.width = '70%';
          if (progressPercent) progressPercent.textContent = '70%';

          const payloadItems = rawScannedItems.map(i => ({
            ma_tk: i.ma_tk,
            gia: i.gia,
            area: i.area,
            khu: i.khu,
            folder: i.folder,
            so_anh: i.so_anh,
            title: i.title
          }));

          const response = await fetch('/api/phan-tich', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-admin-auth': 'true' },
            credentials: 'include',
            body: JSON.stringify({ items: payloadItems })
          });

          if (!response.ok) throw new Error('Lỗi kết nối API phân tích.');
          const resJson = await response.json();
          if (!resJson.success) throw new Error(resJson.error || 'Lỗi phân tích từ server.');

          scanResultItems = resJson.results.map((r, idx) => ({
            ...r,
            rawText: rawScannedItems[idx].rawText,
            baiDangText: rawScannedItems[idx].baiDangText,
            imageHandles: rawScannedItems[idx].imageHandles,
            title: rawScannedItems[idx].title,
            area: rawScannedItems[idx].area,
            selected: r.status === 'giam_gia'
          }));

          if (progressArea) progressArea.style.display = 'none';
          renderScanResults();
          showToast(`✓ Đã quét và phân tích thành công ${scanResultItems.length} thư mục!`, true);

        } catch (err) {
          console.error("Lỗi quét thư mục:", err);
          alert("Không thể hoàn tất quét thư mục: " + (err.message || err));
          const progressArea = document.getElementById('scanProgressArea');
          if (progressArea) progressArea.style.display = 'none';
        }
      }
      window.startFolderScan = startFolderScan;

      let currentBatchItems = [];
      let currentBatchMode = '';
      let batchStats = { successSure: 0, successUpdate: 0, errors: 0, details: [] };

      function openBatchSureModal(mode) {
        currentBatchMode = mode;
        const matched = [];
        scanResultItems.forEach(item => {
          if (item.status === 'nghi_trung' && item.suspectedOlds && item.suspectedOlds.length === 1) {
            const oldP = item.suspectedOlds[0];
            if (!oldP.ma_tk || oldP.ma_tk.trim() === '') {
              const areaDiff = Math.abs((parseFloat(item.area) || 0) - (parseFloat(oldP.area) || 0));
              if (areaDiff <= 1) {
                const samePrice = Math.round(parseFloat(item.gia) || 0) === Math.round(parseFloat(oldP.price) || 0);
                if (mode === 'sure' && samePrice) {
                  matched.push({ item, oldP });
                } else if (mode === 'update_price' && !samePrice) {
                  matched.push({ item, oldP });
                }
              }
            }
          }
        });

        if (matched.length === 0) {
          alert(mode === 'sure' ? "Không có tin chắc chắn nào phù hợp (cùng giá, cùng diện tích, đúng 1 tin cũ chưa có mã)." : "Không có tin cập nhật giá nào phù hợp (khác giá, cùng diện tích, đúng 1 tin cũ chưa có mã).");
          return;
        }

        currentBatchItems = matched;
        batchStats = { successSure: 0, successUpdate: 0, errors: 0, details: [] };

        const modal = document.getElementById('batchPreviewModal');
        const titleEl = document.getElementById('batchPreviewTitle');
        const contentEl = document.getElementById('batchPreviewContent');
        const countText = document.getElementById('batchPreviewCountText');
        const confirmBtn = document.getElementById('btnConfirmBatch');

        if (titleEl) {
          titleEl.textContent = mode === 'sure' ? "🛡️ Xem Trước: Gắn Mã Tất Cả Tin Chắc Chắn" : "📉 Xem Trước: Gắn Mã + Cập Nhật Giá";
        }

        let tableHtml = `
          <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            <thead>
              <tr style="background: var(--bg-secondary); border-bottom: 2px solid var(--border);">
                <th style="padding: 10px;">STT</th>
                <th style="padding: 10px;">Mã TK</th>
                <th style="padding: 10px;">ID Tin Cũ</th>
                <th style="padding: 10px;">Tiêu đề tin cũ</th>
                <th style="padding: 10px;">Diện tích (Quét ➔ Cũ)</th>
                <th style="padding: 10px;">Giá (Quét ➔ Cũ)</th>
              </tr>
            </thead>
            <tbody>
        `;

        matched.forEach((m, idx) => {
          const isFirst5 = idx < 5;
          const bg = isFirst5 ? 'transparent' : 'rgba(100,116,139,0.08)';
          tableHtml += `
            <tr style="border-bottom: 1px solid var(--border); background: ${bg};">
              <td style="padding: 10px;">${idx + 1} ${isFirst5 ? '<span style="color: #16a34a; font-weight:700;">(Lô 1)</span>' : '<span style="color: #64748b;">(Còn lại)</span>'}</td>
              <td style="padding: 10px; font-weight: 700; color: var(--primary);">${m.item.ma_tk}</td>
              <td style="padding: 10px; font-weight: 600;">${m.oldP.id}</td>
              <td style="padding: 10px;" title="${m.oldP.title}">${(m.oldP.title || 'Không có tiêu đề').substring(0, 35)}...</td>
              <td style="padding: 10px;">${m.item.area || '?'}m² ➔ ${m.oldP.area || '?'}m²</td>
              <td style="padding: 10px; font-weight: 700; color: var(--price-color);">${m.item.gia} Tỷ ➔ ${m.oldP.price} Tỷ</td>
            </tr>
          `;
        });

        tableHtml += `</tbody></table>`;
        if (contentEl) contentEl.innerHTML = tableHtml;

        const firstBatchCount = Math.min(matched.length, 5);
        if (countText) {
          countText.textContent = `Tổng số: ${matched.length} tin thỏa mãn. Lần đầu sẽ xử lý ${firstBatchCount} tin đầu tiên.`;
        }
        if (confirmBtn) {
          confirmBtn.textContent = `Xác nhận gắn (${firstBatchCount} tin đầu)`;
          confirmBtn.disabled = false;
        }

        if (modal) modal.style.display = 'flex';
      }
      window.openBatchSureModal = openBatchSureModal;

      function closeBatchPreviewModal() {
        const modal = document.getElementById('batchPreviewModal');
        if (modal) modal.style.display = 'none';
      }
      window.closeBatchPreviewModal = closeBatchPreviewModal;

      async function executeBatchConfirm() {
        const confirmBtn = document.getElementById('btnConfirmBatch');
        const countText = document.getElementById('batchPreviewCountText');
        if (!currentBatchItems || currentBatchItems.length === 0) {
          closeBatchPreviewModal();
          return;
        }

        const batch = currentBatchItems.splice(0, 5);
        if (confirmBtn) confirmBtn.disabled = true;
        if (countText) countText.textContent = `Đang xử lý ${batch.length} tin... Còn lại ${currentBatchItems.length} tin trong hàng đợi.`;

        for (const m of batch) {
          try {
            const res = await fetch('/api/gan-ma-va-cap-nhat-gia', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-admin-auth': 'true' },
              credentials: 'include',
              body: JSON.stringify({
                old_id: m.oldP.id,
                ma_tk: m.item.ma_tk,
                gia: m.item.gia
              })
            });
            const json = await res.json();
            if (!res.ok || !json.success) {
              throw new Error(json.error || 'Lỗi gắn mã');
            }
            if (currentBatchMode === 'sure') {
              batchStats.successSure++;
            } else {
              batchStats.successUpdate++;
            }
            const idx = scanResultItems.indexOf(m.item);
            if (idx !== -1) scanResultItems.splice(idx, 1);
          } catch (err) {
            batchStats.errors++;
            const errMsg = err.message || String(err);
            const displayErr = errMsg.includes('Đã tồn tại') || errMsg.includes('unique') || errMsg.includes('duplicate') || errMsg.includes('ma_tk') ? 'Đã tồn tại' : errMsg;
            batchStats.details.push(`- TK ${m.item.ma_tk} (ID ${m.oldP.id}): ${displayErr}`);
          }
        }

        renderScanResults();
        fetchAllAdminPropertiesFromSupabase();

        if (currentBatchItems.length > 0) {
          if (confirmBtn) {
            confirmBtn.disabled = false;
            confirmBtn.textContent = `Xử lý phần còn lại (còn ${currentBatchItems.length} tin)`;
          }
          if (countText) {
            countText.textContent = `Đã xử lý xong lô 5 tin. Vẫn còn ${currentBatchItems.length} tin chưa xử lý.`;
          }
          showToast(`Đã xử lý xong một phần. Còn ${currentBatchItems.length} tin.`, true);
        } else {
          closeBatchPreviewModal();
          let summaryMsg = `Đã gắn mã ${batchStats.successSure} tin, cập nhật giá ${batchStats.successUpdate} tin, lỗi ${batchStats.errors} tin`;
          if (batchStats.details.length > 0) {
            summaryMsg += "\nChi tiết lỗi:\n" + batchStats.details.join("\n");
          }
          alert(summaryMsg);
          showToast(summaryMsg, batchStats.errors === 0);
        }
      }
      window.executeBatchConfirm = executeBatchConfirm;

      let scanSearchQuery = '';
      let scanSearchTimer = null;

      function removeVietnameseAccents(str) {
        if (!str) return '';
        return str
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/đ/g, 'd')
          .replace(/Đ/g, 'D')
          .toLowerCase()
          .trim();
      }

      function itemMatchesScanSearch(item, queryNorm) {
        if (!queryNorm) return true;
        const fieldsToMatch = [
          item.ma_tk,
          item.title,
          item.folder,
          item.khu,
          item.note
        ];
        if (item.suspectedOlds && Array.isArray(item.suspectedOlds)) {
          item.suspectedOlds.forEach(o => {
            fieldsToMatch.push(o.title);
            fieldsToMatch.push(o.street);
            fieldsToMatch.push(o.ward);
            fieldsToMatch.push(o.address);
          });
        }
        return fieldsToMatch.some(f => f && removeVietnameseAccents(String(f)).includes(queryNorm));
      }

      function handleScanSearchInput(val) {
        const clearBtn = document.getElementById('scanSearchClearBtn');
        if (clearBtn) clearBtn.style.display = val ? 'inline-block' : 'none';
        if (scanSearchTimer) clearTimeout(scanSearchTimer);
        scanSearchTimer = setTimeout(() => {
          scanSearchQuery = val;
          renderScanResults();
        }, 200);
      }
      window.handleScanSearchInput = handleScanSearchInput;

      function clearScanSearch() {
        scanSearchQuery = '';
        const input = document.getElementById('scanSearchInput');
        if (input) input.value = '';
        const clearBtn = document.getElementById('scanSearchClearBtn');
        if (clearBtn) clearBtn.style.display = 'none';
        renderScanResults();
      }
      window.clearScanSearch = clearScanSearch;

      function renderScanResults() {
        const summaryTabs = document.getElementById('scanSummaryTabs');
        const tableContainer = document.getElementById('scanTableContainer');
        const actionBar = document.getElementById('scanActionBar');
        if (summaryTabs) summaryTabs.style.display = 'flex';
        if (tableContainer) tableContainer.style.display = 'block';
        if (actionBar) actionBar.style.display = 'flex';

        let nghiTrungBar = document.getElementById('nghiTrungBatchBar');
        if (!nghiTrungBar) {
          nghiTrungBar = document.createElement('div');
          nghiTrungBar.id = 'nghiTrungBatchBar';
          nghiTrungBar.style.cssText = "display: none; margin-bottom: 14px; gap: 12px; align-items: center; flex-wrap: wrap; background: rgba(217,119,6,0.08); border: 1px solid rgba(217,119,6,0.25); padding: 12px 16px; border-radius: 10px;";
          const tableCont = document.getElementById('scanTableContainer');
          if (tableCont && tableCont.parentNode) {
            tableCont.parentNode.insertBefore(nghiTrungBar, tableCont);
          }
        }
        if (currentScanFilter === 'nghi_trung') {
          nghiTrungBar.style.display = 'flex';
          nghiTrungBar.innerHTML = `
            <div style="font-weight: 700; color: #b45309; font-size: 13.5px;">⚡ Tác vụ hàng loạt (Nghi trùng):</div>
            <button onclick="openBatchSureModal('sure')" style="background: #16a34a; color: #fff; border: none; padding: 7px 14px; border-radius: 6px; font-size: 12.5px; font-weight: 700; cursor: pointer;">🛡️ Gắn mã tất cả tin chắc chắn</button>
            <button onclick="openBatchSureModal('update_price')" style="background: #d97706; color: #fff; border: none; padding: 7px 14px; border-radius: 6px; font-size: 12.5px; font-weight: 700; cursor: pointer;">📉 Gắn mã + cập nhật giá</button>
          `;
        } else {
          nghiTrungBar.style.display = 'none';
        }

        let searchCont = document.getElementById('scanSearchContainer');
        if (!searchCont) {
          searchCont = document.createElement('div');
          searchCont.id = 'scanSearchContainer';
          searchCont.style.cssText = "display: flex; align-items: center; gap: 8px; background: var(--bg-secondary); padding: 10px 14px; border-radius: 10px; border: 1px solid var(--border); margin-bottom: 14px;";
          searchCont.innerHTML = `
            <span style="font-size: 16px;">🔍</span>
            <input type="text" id="scanSearchInput" placeholder="Tìm theo mã TK, tiêu đề, đường, khu..." oninput="handleScanSearchInput(this.value)" value="${scanSearchQuery}" style="flex: 1; border: none; background: transparent; outline: none; font-size: 13.5px; color: var(--text-dark);" />
            <button id="scanSearchClearBtn" onclick="clearScanSearch()" style="display: ${scanSearchQuery ? 'inline-block' : 'none'}; background: none; border: none; font-size: 16px; cursor: pointer; color: var(--text-muted); font-weight: bold;" title="Xóa tìm kiếm">×</button>
          `;
          const tableCont = document.getElementById('scanTableContainer');
          if (tableCont && tableCont.parentNode) {
            tableCont.parentNode.insertBefore(searchCont, tableCont);
          }
        }

        const queryNorm = removeVietnameseAccents(scanSearchQuery);
        const getFilteredByTab = (tabName) => {
          let list = scanResultItems;
          if (tabName === 'moi') list = scanResultItems.filter(i => i.status === 'moi');
          else if (tabName === 'nghi_trung') list = scanResultItems.filter(i => i.status === 'nghi_trung');
          else if (tabName === 'giam_gia') list = scanResultItems.filter(i => i.status === 'giam_gia');
          else if (tabName === 'tang_gia') list = scanResultItems.filter(i => i.status === 'tang_gia');
          else if (tabName === 'trung') list = scanResultItems.filter(i => i.status === 'trung');
          else if (tabName === 'da_ban') list = scanResultItems.filter(i => i.status === 'da_ban');
          else if (tabName === 'error') list = scanResultItems.filter(i => ['thieu_ma', 'thieu_gia', 'thieu_anh', 'trung_trong_thu_muc'].includes(i.status));

          if (queryNorm) {
            list = list.filter(i => itemMatchesScanSearch(i, queryNorm));
          }
          return list;
        };

        const counts = {
          all: queryNorm ? scanResultItems.filter(i => itemMatchesScanSearch(i, queryNorm)).length : scanResultItems.length,
          moi: getFilteredByTab('moi').length,
          nghi_trung: getFilteredByTab('nghi_trung').length,
          giam_gia: getFilteredByTab('giam_gia').length,
          tang_gia: getFilteredByTab('tang_gia').length,
          trung: getFilteredByTab('trung').length,
          da_ban: getFilteredByTab('da_ban').length,
          error: getFilteredByTab('error').length
        };

        document.getElementById('cntAll').textContent = counts.all;
        document.getElementById('cntMoi').textContent = counts.moi;
        document.getElementById('cntNghiTrung').textContent = counts.nghi_trung;
        document.getElementById('cntGiamGia').textContent = counts.giam_gia;
        document.getElementById('cntTangGia').textContent = counts.tang_gia;
        document.getElementById('cntTrung').textContent = counts.trung;
        document.getElementById('cntDaBan').textContent = counts.da_ban;
        document.getElementById('cntError').textContent = counts.error;

        let filtered = getFilteredByTab(currentScanFilter);

        const tbody = document.getElementById('scanTableBody');
        if (!tbody) return;
        tbody.innerHTML = '';

        if (filtered.length === 0) {
          tbody.innerHTML = `<tr><td colspan="8" style="padding: 30px; text-align: center; color: var(--text-muted); font-weight: 600;">Không tìm thấy tin phù hợp</td></tr>`;
          updateScanSelectedCount();
          return;
        }

        filtered.forEach((item) => {
          const tr = document.createElement('tr');
          tr.style.borderBottom = '1px solid var(--border)';
          tr.style.background = item.selected ? 'var(--bg-secondary)' : 'transparent';

          let badgeBg = '#22c55e';
          let badgeText = 'Mới';
          if (item.status === 'nghi_trung') { badgeBg = '#d97706'; badgeText = `⚠️ Nghi trùng (${item.suspectedOlds?.length || 0})`; }
          else if (item.status === 'giam_gia') { badgeBg = '#f97316'; badgeText = `📉 Giảm ${item.chenhLech} Tỷ (${item.phanTram}%)`; }
          else if (item.status === 'tang_gia') { badgeBg = '#eab308'; badgeText = `📈 Tăng ${Math.abs(item.chenhLech)} Tỷ`; }
          else if (item.status === 'trung') { badgeBg = '#64748b'; badgeText = 'Trùng (Không đổi)'; }
          else if (item.status === 'da_ban') { badgeBg = '#dc2626'; badgeText = '🔴 Đã bán'; }
          else if (['thieu_ma', 'thieu_gia', 'thieu_anh', 'trung_trong_thu_muc'].includes(item.status)) { badgeBg = '#ef4444'; badgeText = `⚠️ ${item.note}`; }

          const canSelect = !['thieu_ma', 'thieu_gia', 'thieu_anh', 'trung_trong_thu_muc', 'da_ban'].includes(item.status);

          let suspectedHtml = '';
          if (item.status === 'nghi_trung' && item.suspectedOlds && item.suspectedOlds.length > 0) {
            suspectedHtml = `<div style="margin-top: 6px; padding: 8px; background: rgba(217,119,6,0.06); border: 1px solid rgba(217,119,6,0.2); border-radius: 8px; font-size: 12px;">
              <div style="font-weight: 700; color: #b45309; margin-bottom: 4px;">Tin cũ nghi trùng (${item.suspectedOlds.length}):</div>`;
            item.suspectedOlds.forEach((oldP, idx) => {
              suspectedHtml += `<div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 4px; border-bottom: 1px dashed rgba(217,119,6,0.2); padding-bottom: 4px;">
                <div style="flex: 1; word-break: break-word;">
                  <strong>#${idx+1}</strong>: ${oldP.title || 'Không có tiêu đề'} <br/><span style="color: var(--text-muted); font-size: 11px;">(${oldP.area || '?'}m², ${oldP.price || '?'} Tỷ, ${oldP.ward || oldP.street || ''})</span>
                </div>
                <button onclick="assignMaTkToOld(${scanResultItems.indexOf(item)}, ${oldP.id}, ${item.gia})" style="background: #16a34a; color: #fff; border: none; padding: 4px 8px; border-radius: 6px; font-size: 11px; cursor: pointer; font-weight: 600; white-space: nowrap;">Là tin cũ, gắn mã</button>
              </div>`;
            });
            suspectedHtml += `<div style="margin-top: 6px; display: flex; gap: 6px;">
              <button onclick="postScanAsNew(${scanResultItems.indexOf(item)})" style="background: var(--primary); color: #fff; border: none; padding: 4px 10px; border-radius: 6px; font-size: 11px; cursor: pointer; font-weight: 600;">Là tin mới</button>
              <button onclick="skipScanItem(${scanResultItems.indexOf(item)})" style="background: #64748b; color: #fff; border: none; padding: 4px 10px; border-radius: 6px; font-size: 11px; cursor: pointer; font-weight: 600;">Bỏ qua</button>
            </div></div>`;
          }

          tr.innerHTML = `
            <td style="padding: 12px; text-align: center;">
              <input type="checkbox" ${item.selected ? 'checked' : ''} ${!canSelect ? 'disabled' : ''} onchange="toggleScanItemSelect(${scanResultItems.indexOf(item)}, this.checked)">
            </td>
            <td style="padding: 12px; font-weight: 700; color: var(--primary);">${item.ma_tk || '---'}</td>
            <td style="padding: 12px; font-weight: 600;">${item.khu}</td>
            <td style="padding: 12px;">
              <div style="font-weight: 700;" title="Folder: ${item.folder}">${item.title || item.folder}</div>
              <div style="font-size: 11.5px; color: var(--text-muted);">${item.note}</div>
              ${suspectedHtml}
            </td>
            <td style="padding: 12px; font-weight: 800; color: var(--price-color);">
              ${item.giaCu !== null && item.giaCu !== undefined ? `<span style="text-decoration: line-through; color: var(--text-muted); font-size: 0.9em; margin-right: 4px;">${item.giaCu} Tỷ</span>` : ''}
              <span>${item.gia} Tỷ</span>
            </td>
            <td style="padding: 12px; text-align: center; font-weight: 700;">🖼️ ${item.so_anh}</td>
            <td style="padding: 12px;">
              <span style="background: ${badgeBg}; color: #fff; font-size: 11px; font-weight: 700; padding: 4px 8px; border-radius: 6px; display: inline-block;">${badgeText}</span>
            </td>
            <td style="padding: 12px; text-align: center; white-space: nowrap;">
              <div style="display: flex; gap: 6px; justify-content: center; align-items: center;">
                <button type="button" onclick="openScanQuickView(${scanResultItems.indexOf(item)})" style="background: #3b82f6; color: #fff; border: none; padding: 5px 10px; border-radius: 6px; font-size: 11.5px; cursor: pointer; font-weight: 600;" title="Xem nhanh mô tả tóm tắt">👁️ Xem nhanh</button>
                <button type="button" onclick="skipScanItem(${scanResultItems.indexOf(item)})" style="background: #64748b; color: #fff; border: none; padding: 5px 10px; border-radius: 6px; font-size: 11.5px; cursor: pointer; font-weight: 600;" title="Bỏ qua tin này">🗑️ Bỏ qua</button>
              </div>
            </td>
          `;
          tbody.appendChild(tr);
        });

        updateScanSelectedCount();
      }
      window.renderScanResults = renderScanResults;

      function openScanQuickView(itemIdx) {
        const item = scanResultItems[itemIdx];
        if (!item) return;
        const modal = document.getElementById('scanQuickViewModal');
        const titleEl = document.getElementById('scanQuickViewTitle');
        const contentEl = document.getElementById('scanQuickViewContent');
        if (titleEl) titleEl.textContent = `📋 Xem Nhanh: ${item.ma_tk || '---'} - ${item.title || item.folder}`;
        if (contentEl) {
          contentEl.innerHTML = `
            <div style="margin-bottom: 12px; font-weight: bold; color: var(--primary);">Khu vực: ${escapeHtml(item.khu)} | Giá: ${item.gia} Tỷ | Diện tích: ${item.area || '?'} m² | Ảnh: ${item.so_anh} ảnh</div>
            <hr style="border: 0; border-top: 1px solid var(--border); margin: 12px 0;" />
            <div style="font-weight: bold; margin-bottom: 6px;">Nội dung file .txt thô:</div>
            <div style="background: var(--bg-secondary); padding: 12px; border-radius: 8px; border: 1px solid var(--border); margin-bottom: 12px; white-space: pre-wrap;">${escapeHtml(item.rawText || 'Không có nội dung thô.')}</div>
            ${item.baiDangText ? `<div style="font-weight: bold; margin-bottom: 6px;">Nội dung bai-dang.txt:</div><div style="background: var(--bg-secondary); padding: 12px; border-radius: 8px; border: 1px solid var(--border); white-space: pre-wrap;">${escapeHtml(item.baiDangText)}</div>` : ''}
          `;
        }
        if (modal) modal.style.display = 'flex';
      }
      window.openScanQuickView = openScanQuickView;

      function closeScanQuickView() {
        const modal = document.getElementById('scanQuickViewModal');
        if (modal) modal.style.display = 'none';
      }
      window.closeScanQuickView = closeScanQuickView;

      function filterScanResults(tab) {
        currentScanFilter = tab;
        document.querySelectorAll('.scan-tab-btn').forEach(btn => {
          btn.style.background = 'var(--card-bg)';
          btn.style.color = 'var(--text-dark)';
        });
        if (event && event.target) {
          event.target.style.background = 'var(--primary)';
          event.target.style.color = '#fff';
        }
        renderScanResults();
      }
      window.filterScanResults = filterScanResults;

      function toggleScanItemSelect(idx, checked) {
        if (scanResultItems[idx]) {
          scanResultItems[idx].selected = checked;
          updateScanSelectedCount();
        }
      }
      window.toggleScanItemSelect = toggleScanItemSelect;

      function toggleSelectAllScan(chk) {
        const isChecked = chk.checked;
        scanResultItems.forEach(item => {
          if (!['thieu_ma', 'thieu_gia', 'thieu_anh', 'trung_trong_thu_muc', 'da_ban'].includes(item.status)) {
            item.selected = isChecked;
          }
        });
        renderScanResults();
      }
      window.toggleSelectAllScan = toggleSelectAllScan;

      function updateScanSelectedCount() {
        const selectedMoi = scanResultItems.filter(i => i.selected && i.status === 'moi').length;
        const selectedGiam = scanResultItems.filter(i => i.selected && i.status === 'giam_gia').length;
        const txt = document.getElementById('scanSelectedCountText');
        if (txt) {
          txt.textContent = `Đã chọn: ${selectedMoi} mới, ${selectedGiam} cập nhật giá`;
        }
      }

      async function assignMaTkToOld(itemIdx, oldId, price) {
        const item = scanResultItems[itemIdx];
        if (!item || !item.ma_tk) {
          alert("Không tìm thấy mã TK hợp lệ.");
          return;
        }
        if (!confirm(`Xác nhận gán mã ${item.ma_tk} cho tin cũ ID ${oldId}?`)) return;

        try {
          const res = await fetch('/api/gan-ma-va-cap-nhat-gia', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-admin-auth': 'true' },
            credentials: 'include',
            body: JSON.stringify({ old_id: oldId, ma_tk: item.ma_tk, gia: price })
          });
          const json = await res.json();
          if (!res.ok || !json.success) {
            throw new Error(json.error || 'Lỗi khi gắn mã');
          }
          showToast(`✓ Đã gắn mã ${item.ma_tk} cho tin cũ thành công!`, true);
          scanResultItems.splice(itemIdx, 1);
          renderScanResults();
          fetchAllAdminPropertiesFromSupabase();
        } catch (err) {
          const errMsg = err.message || String(err);
          if (errMsg.includes('Đã tồn tại') || errMsg.includes('unique') || errMsg.includes('duplicate') || errMsg.includes('ma_tk')) {
            alert("Đã tồn tại");
          } else {
            alert("Lỗi: " + errMsg);
          }
        }
      }
      window.assignMaTkToOld = assignMaTkToOld;

      async function postScanAsNew(itemIdx) {
        const item = scanResultItems[itemIdx];
        if (!item) return;
        if (!confirm(`Xác nhận đăng tin ${item.ma_tk} như tin mới?`)) return;

        try {
          const uploadedUrls = [];
          if (item.imageHandles && item.imageHandles.length > 0) {
            for (const imgHandle of item.imageHandles) {
              const file = imgHandle instanceof File ? imgHandle : await imgHandle.getFile();
              const base64 = await new Promise((resolve) => {
                const reader = new FileReader();
                reader.onload = (e) => resolve(e.target.result);
                reader.readAsDataURL(file);
              });
              const uploadedUrl = await uploadBase64ToCloudinary(base64);
              if (uploadedUrl && !uploadedUrl.startsWith('data:')) {
                uploadedUrls.push(uploadedUrl);
              }
            }
          }

          const res = await fetch('/api/nguon-nhap', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-admin-auth': 'true' },
            credentials: 'include',
            body: JSON.stringify({
              ma_tk: item.ma_tk,
              noi_dung_tho: item.rawText,
              bai_dang_tho: item.baiDangText,
              gia: item.gia,
              image_urls: uploadedUrls,
              khu: item.khu
            })
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok || json.status === 'loi') {
            const errObj = new Error(json.error || 'Lỗi đăng tin');
            errObj.code = json.code;
            throw errObj;
          }
          showToast(`✓ Đăng tin mới ${item.ma_tk} thành công!`, true);
          scanResultItems.splice(itemIdx, 1);
          renderScanResults();
          fetchAllAdminPropertiesFromSupabase();
        } catch (err) {
          const errMsg = err.message || String(err);
          if (err?.code === 'RLS_POLICY_ERROR' || /row-level security|bị chặn bởi RLS/i.test(errMsg)) {
            await handleSupabaseRlsFixPrompt(errMsg);
          } else if (errMsg.includes('Đã tồn tại') || errMsg.includes('unique') || errMsg.includes('duplicate') || errMsg.includes('ma_tk')) {
            showToast("Mã TK này đã tồn tại trên hệ thống!", false);
          } else {
            showToast("Lỗi: " + errMsg, false);
          }
        }
      }
      window.postScanAsNew = postScanAsNew;

      async function handleSupabaseRlsFixPrompt(detailMsg) {
        const sqlFix = [
          'GRANT USAGE ON SCHEMA public TO anon, authenticated;',
          'GRANT ALL ON TABLE properties_hometea, chu_nha_can_ban, facebook_pages, facebook_post_history, gia_lich_su TO anon, authenticated;',
          'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;',
          'ALTER TABLE properties_hometea ENABLE ROW LEVEL SECURITY;',
          'DROP POLICY IF EXISTS "Cho phép tất cả đọc" ON properties_hometea;',
          'DROP POLICY IF EXISTS "Cho phép tất cả thêm" ON properties_hometea;',
          'DROP POLICY IF EXISTS "Cho phép tất cả sửa" ON properties_hometea;',
          'DROP POLICY IF EXISTS "Cho phép tất cả xóa" ON properties_hometea;',
          'DROP POLICY IF EXISTS "Cho phép toàn quyền properties_hometea" ON properties_hometea;',
          'CREATE POLICY "Cho phép toàn quyền properties_hometea" ON properties_hometea FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);'
        ].join('\n');
        showToast('⚠️ Supabase đang chặn ghi do thiếu chính sách RLS!', false);
        if (typeof showCustomConfirm === 'function') {
          const copySql = await showCustomConfirm(
            'Chưa Mở Quyền Ghi (RLS) Trên Supabase Mới',
            `${detailMsg}\n\nBạn có muốn sao chép ngay đoạn SQL mở quyền cho bảng properties_hometea để dán vào Supabase -> SQL Editor -> Run không?`,
            'Sao chép SQL mở quyền',
            '#f97316',
            '🔐'
          );
          if (copySql) {
            try {
              await navigator.clipboard.writeText(sqlFix);
              showToast('📋 Đã sao chép SQL mở quyền RLS! Hãy dán vào Supabase SQL Editor và bấm Run.', true);
            } catch (clipErr) {
              fallbackCopyText(sqlFix);
            }
          }
        }
      }

      function skipScanItem(itemIdx) {
        scanResultItems.splice(itemIdx, 1);
        renderScanResults();
        showToast("Đã bỏ qua tin quét.", true);
      }
      window.skipScanItem = skipScanItem;

      async function executeSelectedScanPost() {
        const selectedItems = scanResultItems.filter(i => i.selected);
        if (selectedItems.length === 0) {
          showToast("Vui lòng chọn ít nhất một tin hợp lệ để đăng hoặc cập nhật!", false);
          return;
        }
        const priceMode = document.getElementById("scanPriceModeSelect")?.value || "ngay";
        let rlsPromptShown = false;
        for (const item of selectedItems) {
          console.log("Bắt đầu xử lý tin:", item.ma_tk);
          showToast(`Đang xử lý tin ${item.ma_tk}...`, true);
          try {
            const uploadedUrls = [];
            if (item.imageHandles && item.imageHandles.length > 0) {
              for (const imgHandle of item.imageHandles) {
                const file = imgHandle instanceof File ? imgHandle : await imgHandle.getFile();
                const base64 = await new Promise((resolve) => {
                  const reader = new FileReader();
                  reader.onload = (e) => resolve(e.target.result);
                  reader.readAsDataURL(file);
                });
                const uploadedUrl = await uploadBase64ToCloudinary(base64);
                if (uploadedUrl && !uploadedUrl.startsWith("data:")) {
                  uploadedUrls.push(uploadedUrl);
                }
              }
            }
            console.log("Upload ảnh xong, số lượng:", uploadedUrls.length);
            const postRes = await fetch("/api/nguon-nhap", {
              method: "POST",
              headers: { "Content-Type": "application/json", "x-admin-auth": "true" },
              credentials: "include",
              body: JSON.stringify({
                ma_tk: item.ma_tk,
                noi_dung_tho: item.rawText,
                bai_dang_tho: item.baiDangText,
                gia: item.gia,
                image_urls: uploadedUrls,
                khu: item.khu,
                price_mode: priceMode
              })
            });
            const postJson = await postRes.json().catch(() => ({}));
            console.log("Ghi database xong, kết quả:", postJson);
            if (!postRes.ok || postJson.status === "loi") {
              const errObj = new Error(postJson.error || "Lỗi đăng tin");
              errObj.code = postJson.code;
              throw errObj;
            }
            let successMsg = "";
            if (postJson.status === "cap_nhat_gia" || postJson.status === "cho_duyet") {
              const oldP = postJson.old_price !== undefined && postJson.old_price !== null ? postJson.old_price : (item.giaCu !== null ? item.giaCu : "?");
              const newP = postJson.new_price !== undefined && postJson.new_price !== null ? postJson.new_price : item.gia;
              successMsg = `Đã cập nhật giá TK${item.ma_tk}: ${oldP} → ${newP} tỷ`;
            } else {
              successMsg = `Thành công! Đã tạo tin mới TK${item.ma_tk}`;
            }
            showToast(successMsg, true);
            const idx = scanResultItems.indexOf(item);
            if (idx !== -1) scanResultItems.splice(idx, 1);
          } catch (err) {
            const errMsg = err.message || String(err);
            console.warn("Không thể xử lý tin:", errMsg);
            if (err?.code === "RLS_POLICY_ERROR" || /row-level security|bị chặn bởi RLS/i.test(errMsg)) {
              if (!rlsPromptShown) {
                rlsPromptShown = true;
                await handleSupabaseRlsFixPrompt(errMsg);
              }
              break;
            }
            let finalMsg = errMsg;
            if (errMsg.includes("Đã tồn tại") || errMsg.includes("unique") || errMsg.includes("duplicate") || errMsg.includes("ma_tk")) {
              finalMsg = "Đã tồn tại";
            }
            showToast(`Lỗi: ${finalMsg}`, false);
          }
        }
        renderScanResults();
        fetchAllAdminPropertiesFromSupabase();
      }
      window.executeSelectedScanPost = executeSelectedScanPost;

      function downloadScanReport() {
        const reportLines = ["=== BÁO CÁO QUÉT THƯ MỤC BĐS ===", `Thời gian: ${new Date().toLocaleString()}`, ""];
        scanResultItems.forEach(i => {
          reportLines.push(`[${i.status.toUpperCase()}] Mã TK: ${i.ma_tk || 'N/A'} | Khu: ${i.khu} | Folder: ${i.folder} | Giá: ${i.gia} Tỷ | Ghi chú: ${i.note}`);
        });
        const blob = new Blob([reportLines.join('\n')], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `bao-cao-quet-bds-${Date.now()}.txt`;
        a.click();
      }
      window.downloadScanReport = downloadScanReport;

      /* ==========================================
         ADMIN DASHBOARD, CRUD, DUPLICATES, REPORTS, INBOX, FACEBOOK & HOMEPAGE CONTROLLERS
         ========================================== */

      window.uploadedImagesList = window.uploadedImagesList || [];
      let currentAdminTab = 'products';
      let currentPriceAnalysisTab = 'land';
      let currentInboxFilter = 'all';
      let marketPriceExpanded = false;
      let pendingDuplicateSaveStatus = 'published';
      let pendingDuplicateTopMatchId = null;
      let currentFbModalPropId = null;
      let fbPagesCache = [];
      let storagePopupListenerAttached = false;

      function normalizeSimpleText(str) {
        if (!str) return '';
        return String(str)
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/đ/g, 'd')
          .replace(/Đ/g, 'D')
          .toLowerCase()
          .replace(/\s+/g, ' ')
          .trim();
      }

      function computePropertyPairScore(a, b) {
        if (!a || !b || String(a.id) === String(b.id)) return 0;
        const maA = (a.ma_tk || '').trim().toUpperCase();
        const maB = (b.ma_tk || '').trim().toUpperCase();
        if (maA && maB && maA === maB) return 10;

        let score = 0;
        const wardA = normalizeSimpleText(a.ward);
        const wardB = normalizeSimpleText(b.ward);
        if (wardA && wardB && wardA !== wardB) return 0;
        if (wardA && wardB && wardA === wardB) score += 2;

        const streetA = normalizeSimpleText(a.street);
        const streetB = normalizeSimpleText(b.street);
        if (streetA && streetB && (streetA === streetB || streetA.includes(streetB) || streetB.includes(streetA))) {
          score += 2;
        }

        const hnA = normalizeSimpleText(a.houseNumber || a.house_number);
        const hnB = normalizeSimpleText(b.houseNumber || b.house_number);
        if (hnA && hnB && hnA === hnB && score >= 2) {
          score += 4;
        }

        const areaA = parseFloat(a.area) || 0;
        const areaB = parseFloat(b.area) || 0;
        if (areaA > 0 && areaB > 0 && Math.abs(areaA - areaB) <= 1) {
          score += 2;
        } else if (areaA > 0 && areaB > 0 && Math.abs(areaA - areaB) > 5) {
          return 0;
        }

        const priceA = parseFloat(a.price) || 0;
        const priceB = parseFloat(b.price) || 0;
        if (priceA > 0 && priceB > 0 && Math.abs(priceA - priceB) <= 0.1) {
          score += 1;
        }

        const titleA = normalizeSimpleText(a.title);
        const titleB = normalizeSimpleText(b.title);
        if (titleA && titleB && titleA === titleB) {
          score += 4;
        }
        return score;
      }

      function computeDuplicateGroups() {
        if (duplicateGroupsCache) return duplicateGroupsCache;
        const strictIds = new Set();
        const suspectIds = new Set();
        const matchesById = new Map();

        const buckets = new Map();
        propertyData.forEach(p => {
          if (!p) return;
          const wKey = normalizeSimpleText(p.ward) || '_noward';
          if (!buckets.has(wKey)) buckets.set(wKey, []);
          buckets.get(wKey).push(p);
        });

        const addMatch = (id1, prop2, score) => {
          const k = String(id1);
          if (!matchesById.has(k)) matchesById.set(k, []);
          matchesById.get(k).push({ id: prop2.id, title: prop2.title, price: prop2.price, area: prop2.area, ward: prop2.ward, score });
        };

        // Check identical ma_tk across all items
        const maTkMap = new Map();
        propertyData.forEach(p => {
          const code = (p?.ma_tk || '').trim().toUpperCase();
          if (!code) return;
          if (!maTkMap.has(code)) maTkMap.set(code, []);
          maTkMap.get(code).push(p);
        });
        maTkMap.forEach(list => {
          if (list.length > 1) {
            for (let i = 0; i < list.length; i++) {
              for (let j = i + 1; j < list.length; j++) {
                strictIds.add(String(list[i].id));
                strictIds.add(String(list[j].id));
                addMatch(list[i].id, list[j], 10);
                addMatch(list[j].id, list[i], 10);
              }
            }
          }
        });

        buckets.forEach(list => {
          for (let i = 0; i < list.length; i++) {
            const a = list[i];
            const areaA = parseFloat(a.area) || 0;
            for (let j = i + 1; j < list.length; j++) {
              const b = list[j];
              const areaB = parseFloat(b.area) || 0;
              if (areaA > 0 && areaB > 0 && Math.abs(areaA - areaB) > 5) continue;
              const score = computePropertyPairScore(a, b);
              if (score >= 6) {
                strictIds.add(String(a.id));
                strictIds.add(String(b.id));
                addMatch(a.id, b, score);
                addMatch(b.id, a, score);
              } else if (score >= 4) {
                suspectIds.add(String(a.id));
                suspectIds.add(String(b.id));
                addMatch(a.id, b, score);
                addMatch(b.id, a, score);
              }
            }
          }
        });

        duplicateGroupsCache = { strictIds, suspectIds, matchesById };
        return duplicateGroupsCache;
      }

      function isIncompleteProperty(p) {
        if (!p) return true;
        const hasWard = !!(p.ward && p.ward.trim() !== '');
        const hasArea = parseFloat(p.area) > 0;
        const hasPrice = parseFloat(p.price) > 0;
        const hasDesc = !!(p.desc && p.desc.trim().length >= 20);
        const imgs = cleanImageUrlsList(p.imgList && p.imgList.length ? p.imgList : p.img);
        return !hasWard || !hasArea || !hasPrice || !hasDesc || imgs.length === 0;
      }

      function toggleShowSuspectDuplicates(checked) {
        showSuspectDuplicates = !!checked;
        renderAdminTable();
      }
      window.toggleShowSuspectDuplicates = toggleShowSuspectDuplicates;

      function switchAdminSubTab(subTab) {
        currentAdminSubTab = subTab || 'all';
        const tabs = ['all', 'selling', 'featured', 'new', 'sold', 'draft', 'duplicate', 'incomplete'];
        tabs.forEach(t => {
          const btn = document.getElementById('adminSubTab_' + t);
          if (!btn) return;
          if (t === currentAdminSubTab) {
            btn.style.background = 'var(--accent)';
            btn.style.color = '#ffffff';
            btn.style.border = 'none';
          } else {
            btn.style.background = 'var(--bg-light)';
            btn.style.color = 'var(--text-dark)';
            btn.style.border = '1px solid var(--border)';
          }
        });
        renderAdminTable();
      }
      window.switchAdminSubTab = switchAdminSubTab;

      function switchAdminTab(tabName) {
        currentAdminTab = tabName || 'products';
        const map = {
          products: { btn: 'adminTabBtnProducts', content: 'adminTabContentProducts' },
          reports: { btn: 'adminTabBtnReports', content: 'adminTabContentReports' },
          inbox: { btn: 'adminTabBtnInbox', content: 'adminTabContentInbox' }
        };
        Object.keys(map).forEach(key => {
          const btn = document.getElementById(map[key].btn);
          const content = document.getElementById(map[key].content);
          const isActive = key === currentAdminTab;
          if (btn) {
            btn.classList.toggle('active', isActive);
            btn.style.borderBottom = isActive ? '3px solid var(--accent)' : '3px solid transparent';
            btn.style.color = isActive ? 'var(--primary)' : 'var(--text-muted)';
          }
          if (content) {
            content.style.display = isActive ? 'block' : 'none';
          }
        });
        if (currentAdminTab === 'reports') {
          renderAdminReports();
        } else if (currentAdminTab === 'inbox') {
          filterInbox(currentInboxFilter);
        } else {
          renderAdminTable();
        }
      }
      window.switchAdminTab = switchAdminTab;

      function renderAdminTable() {
        const tbody = document.getElementById('adminTableBody');
        if (!tbody) return;

        const dupInfo = computeDuplicateGroups();
        const isItemPublished = (p) => {
          const isDraft = p.publish_status === 'draft' || p.publishStatus === 'draft' || (p.badge && /bản\s*nháp/i.test(p.badge));
          return !isDraft && (p.publish_status === 'published' || p.publishStatus === 'published');
        };
        const isItemSold = (p) => p.isSold === true || p.is_sold === true;
        const isItemDraft = (p) => !isItemPublished(p);
        const isItemFeatured = (p) => isItemPublished(p) && !isItemSold(p) && (p.is_featured === true || p.is_featured === 'true');
        const isItemNew = (p) => {
          if (!isItemPublished(p) || isItemSold(p)) return false;
          const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
          const pubTime = p.published_at || p.publishedAt || p.created_at || p.createdAt ? new Date(p.published_at || p.publishedAt || p.created_at || p.createdAt).getTime() : 0;
          return pubTime > 0 && (Date.now() - pubTime) <= threeDaysMs;
        };
        const isItemDuplicate = (p) => {
          const idStr = String(p.id);
          return dupInfo.strictIds.has(idStr) || (showSuspectDuplicates && dupInfo.suspectIds.has(idStr));
        };

        const counts = {
          all: propertyData.length,
          selling: propertyData.filter(p => isItemPublished(p) && !isItemSold(p)).length,
          featured: propertyData.filter(isItemFeatured).length,
          new: propertyData.filter(isItemNew).length,
          sold: propertyData.filter(isItemSold).length,
          draft: propertyData.filter(isItemDraft).length,
          duplicate: propertyData.filter(isItemDuplicate).length,
          incomplete: propertyData.filter(isIncompleteProperty).length
        };

        const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = String(val); };
        setTxt('adminAllCount', counts.all);
        setTxt('adminSellingCount', counts.selling);
        setTxt('adminFeaturedCount', counts.featured);
        setTxt('adminNewCount', counts.new);
        setTxt('adminSoldCount', counts.sold);
        setTxt('adminDraftCount', counts.draft);
        setTxt('adminDuplicateCount', counts.duplicate);
        setTxt('adminIncompleteCount', counts.incomplete);

        const lblSuspect = document.getElementById('lblShowSuspectDuplicates');
        if (lblSuspect) {
          lblSuspect.style.display = currentAdminSubTab === 'duplicate' ? 'inline-flex' : 'none';
        }

        let list = propertyData.filter(p => {
          if (!p) return false;
          if (currentAdminSubTab === 'all') return true;
          if (currentAdminSubTab === 'selling') return isItemPublished(p) && !isItemSold(p);
          if (currentAdminSubTab === 'featured') return isItemFeatured(p);
          if (currentAdminSubTab === 'new') return isItemNew(p);
          if (currentAdminSubTab === 'sold') return isItemSold(p);
          if (currentAdminSubTab === 'draft') return isItemDraft(p);
          if (currentAdminSubTab === 'duplicate') return isItemDuplicate(p);
          if (currentAdminSubTab === 'incomplete') return isIncompleteProperty(p);
          return true;
        });

        const searchRaw = document.getElementById('adminSearchQuery')?.value || '';
        const searchNorm = normalizeSimpleText(searchRaw);
        const wardFilter = document.getElementById('adminFilterWard')?.value || '';
        const sortBy = document.getElementById('adminFilterSort')?.value || 'newest';

        if (wardFilter) {
          const wfNorm = normalizeSimpleText(wardFilter);
          list = list.filter(p => normalizeSimpleText(p.ward).includes(wfNorm));
        }

        if (searchNorm) {
          list = list.filter(p => {
            const hay = normalizeSimpleText(`${p.id} ${p.ma_tk || ''} ${p.title || ''} ${p.street || ''} ${p.ward || ''} ${p.address || ''} ${p.desc || ''} ${p.noi_dung_tho || ''}`);
            return hay.includes(searchNorm);
          });
        }

        if (sortBy === 'discount') {
          list = list.filter(p => (p.isPriceReduced || p.is_price_reduced) && p.oldPrice && p.price < p.oldPrice);
        } else if (sortBy === 'duplicates') {
          list = list.filter(p => dupInfo.strictIds.has(String(p.id)) || dupInfo.suspectIds.has(String(p.id)));
        }

        list = [...list].sort((a, b) => {
          if (sortBy === 'oldest') return getEffectiveTime(a) - getEffectiveTime(b);
          if (sortBy === 'price_asc') return (parseFloat(a.price) || 0) - (parseFloat(b.price) || 0);
          if (sortBy === 'price_desc') return (parseFloat(b.price) || 0) - (parseFloat(a.price) || 0);
          if (sortBy === 'area_desc') return (parseFloat(b.area) || 0) - (parseFloat(a.area) || 0);
          return getEffectiveTime(b) - getEffectiveTime(a);
        });

        setTxt('adminFilteredCount', `Đang hiển thị ${list.length} sản phẩm`);

        if (list.length === 0) {
          tbody.innerHTML = `<tr><td colspan="5" style="padding: 40px 16px; text-align: center; color: var(--text-muted); font-weight: 600;">Không có sản phẩm nào trong mục này.</td></tr>`;
          return;
        }

        const fallbackSvg = "data:image/svg+xml;charset=UTF-8,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%22160%22%20height=%22120%22%3E%3Crect%20width=%22100%25%22%20height=%22100%25%22%20fill=%22%230c1524%22/%3E%3Ctext%20x=%2250%25%22%20y=%2250%25%22%20dominant-baseline=%22middle%22%20text-anchor=%22middle%22%20font-family=%22system-ui%22%20font-size=%2212%22%20fill=%22%23f97316%22%3EThanh%20Tr%C3%A0%3C/text%3E%3C/svg%3E";

        const rowsHtml = list.map(p => {
          const imgs = cleanImageUrlsList(p.imgList && p.imgList.length ? p.imgList : p.img);
          const thumbSrc = imgs.length > 0 ? getOptimizedCloudinaryUrl(imgs[0], 160, 120, false) : fallbackSvg;
          const isFeatured = p.is_featured === true || p.is_featured === 'true';
          const isSold = isItemSold(p);
          const isDraft = isItemDraft(p);
          const isPendingPrice = p.gia_nguon_cho_duyet !== undefined && p.gia_nguon_cho_duyet !== null && !isNaN(parseFloat(p.gia_nguon_cho_duyet));
          const dupMatches = dupInfo.matchesById.get(String(p.id)) || [];

          let tagsHtml = '';
          if (p.ma_tk) tagsHtml += `<span style="background: rgba(37,99,235,0.1); color: #2563eb; padding: 2px 6px; border-radius: 4px; font-size: 11px; font-weight: 700;">${escapeHtml(p.ma_tk)}</span>`;
          tagsHtml += `<span style="background: var(--bg-secondary); color: var(--text-muted); padding: 2px 6px; border-radius: 4px; font-size: 11px; font-weight: 600;">#${escapeHtml(p.id)}</span>`;
          if (isFeatured) tagsHtml += `<span style="background: rgba(249,115,22,0.12); color: #ea580c; padding: 2px 6px; border-radius: 4px; font-size: 11px; font-weight: 700;">⭐ Nổi bật</span>`;
          if (isSold) tagsHtml += `<span style="background: rgba(239,68,68,0.12); color: #dc2626; padding: 2px 6px; border-radius: 4px; font-size: 11px; font-weight: 700;">🔴 Đã bán</span>`;
          if (isDraft) tagsHtml += `<span style="background: rgba(100,116,139,0.15); color: #475569; padding: 2px 6px; border-radius: 4px; font-size: 11px; font-weight: 700;">📝 Bản nháp</span>`;
          if (dupMatches.length > 0) tagsHtml += `<span style="background: rgba(245,158,11,0.15); color: #b45309; padding: 2px 6px; border-radius: 4px; font-size: 11px; font-weight: 700;">⚠️ Trùng (${dupMatches.length})</span>`;

          const pendingPriceHtml = isPendingPrice ? `
            <div style="margin-top: 6px; padding: 6px 8px; background: #fffbeb; border: 1px solid #fde68a; border-radius: 6px; font-size: 11.5px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
              <span style="color: #92400e; font-weight: 700;">⏳ Giá nguồn mới: ${p.gia_nguon_cho_duyet} Tỷ</span>
              <button type="button" onclick="approvePendingPrice('${p.id}', 'approve')" style="background: #16a34a; color: #fff; border: none; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 700; cursor: pointer;">Duyệt</button>
              <button type="button" onclick="approvePendingPrice('${p.id}', 'reject')" style="background: #ef4444; color: #fff; border: none; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 700; cursor: pointer;">Từ chối</button>
            </div>
          ` : '';

          const priceHtml = (p.isPriceReduced && p.oldPrice && p.price < p.oldPrice)
            ? `<div style="text-decoration: line-through; color: var(--text-muted); font-size: 11.5px;">${p.oldPrice} Tỷ</div><div style="font-weight: 800; color: var(--price-color, #ea580c);">${p.price} Tỷ</div>`
            : `<div style="font-weight: 800; color: var(--price-color, #ea580c);">${p.price || 0} Tỷ</div>`;

          return `
            <tr style="border-bottom: 1px solid var(--border); transition: background 0.15s;">
              <td style="padding: 12px 16px;">
                <img src="${thumbSrc}" alt="" loading="lazy" style="width: 78px; height: 58px; object-fit: cover; border-radius: 8px; border: 1px solid var(--border); display: block;" onerror="this.src='${fallbackSvg}'">
              </td>
              <td style="padding: 12px 16px;">
                <div style="font-weight: 700; color: var(--text-dark); font-size: 14px; line-height: 1.35; margin-bottom: 5px;">${escapeHtml(p.title || 'Chưa có tiêu đề')}</div>
                <div style="display: flex; flex-wrap: wrap; gap: 5px; align-items: center; margin-bottom: 4px;">${tagsHtml}</div>
                <div style="font-size: 12px; color: var(--text-muted);">
                  📐 ${p.area || '?'}m² • 🏢 ${formatFloors(p.floors)} • 👁️ ${p.views || 0} lượt xem
                </div>
                ${pendingPriceHtml}
              </td>
              <td style="padding: 12px 16px; white-space: nowrap;">${priceHtml}</td>
              <td style="padding: 12px 16px;">
                <div style="font-weight: 600; color: var(--text-dark); font-size: 13px;">${escapeHtml(p.ward || 'Chưa rõ phường')}</div>
                <div style="font-size: 11.5px; color: var(--text-muted);">${escapeHtml(p.street || '')}</div>
              </td>
              <td style="padding: 12px 16px; text-align: center;">
                <div style="display: flex; gap: 6px; justify-content: center; flex-wrap: wrap;">
                  <button type="button" onclick="inlineToggleFeatured('${p.id}')" title="${isFeatured ? 'Bỏ nổi bật' : 'Đánh dấu nổi bật'}" style="padding: 6px 9px; border-radius: 6px; border: 1px solid ${isFeatured ? '#f97316' : 'var(--border)'}; background: ${isFeatured ? 'rgba(249,115,22,0.15)' : 'var(--bg-secondary)'}; color: ${isFeatured ? '#ea580c' : 'var(--text-dark)'}; font-size: 12px; font-weight: 700; cursor: pointer;">⭐</button>
                  <button type="button" onclick="showAdminForm('${p.id}')" title="Chỉnh sửa tin" style="padding: 6px 10px; border-radius: 6px; border: none; background: #0284c7; color: #fff; font-size: 12px; font-weight: 700; cursor: pointer;">✏️ Sửa</button>
                  <button type="button" onclick="openFacebookPublishModal('${p.id}')" title="Đăng lên Facebook" style="padding: 6px 10px; border-radius: 6px; border: none; background: #1877f2; color: #fff; font-size: 12px; font-weight: 700; cursor: pointer;">📘 FB</button>
                  <button type="button" onclick="deleteAdminProperty('${p.id}')" title="Xóa tin" style="padding: 6px 10px; border-radius: 6px; border: none; background: #ef4444; color: #fff; font-size: 12px; font-weight: 700; cursor: pointer;">🗑️</button>
                </div>
              </td>
            </tr>
          `;
        });

        tbody.innerHTML = rowsHtml.join('');
      }
      window.renderAdminTable = renderAdminTable;

      async function persistAdminPropertyToCloud(method, id, payload) {
        let shouldFallbackDirectRest = false;
        try {
          const apiRes = await fetch('/api/admin-properties', {
            method,
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              'x-admin-auth': 'true'
            },
            body: JSON.stringify(method === 'DELETE' ? { id } : (id ? { id, payload } : { payload }))
          });
          if (apiRes.ok) {
            const apiJson = await apiRes.json().catch(() => null);
            if (!apiJson || !apiJson.success) {
              throw new Error(apiJson?.error || 'Phản hồi từ /api/admin-properties không hợp lệ.');
            }
            return method === 'DELETE' ? { deletedId: apiJson.deletedId ?? id } : apiJson.data;
          }
          if (apiRes.status === 404) {
            const text404 = await apiRes.text().catch(() => '');
            let json404 = null;
            try { json404 = JSON.parse(text404); } catch (e) {}
            if (json404 && json404.success === false && json404.error) {
              const e = new Error(json404.error);
              e.code = json404.code;
              throw e;
            }
            shouldFallbackDirectRest = true;
          } else {
            const errText = await apiRes.text().catch(() => '');
            let errJson = null;
            try { errJson = JSON.parse(errText); } catch (e) {}
            const msg = errJson?.error || errText || `HTTP ${apiRes.status}`;
            console.error(`[Cloud Persist] Lỗi ${method} /api/admin-properties:`, { status: apiRes.status, body: errText });
            const e = new Error(msg);
            e.code = errJson?.code;
            throw e;
          }
        } catch (apiErr) {
          if (!shouldFallbackDirectRest && !(apiErr instanceof TypeError)) {
            throw apiErr;
          }
          shouldFallbackDirectRest = true;
        }

        if (!supabaseUrl || !supabaseAnonKey) {
          try {
            const cfgRes = await fetch('/api/system?action=supabase-config', { cache: 'no-store' });
            if (cfgRes.ok) {
              const cfg = await cfgRes.json();
              if (cfg.supabaseUrl && cfg.supabaseAnonKey) {
                supabaseUrl = cfg.supabaseUrl;
                supabaseAnonKey = cfg.supabaseAnonKey;
                localStorage.setItem('supabase_url', supabaseUrl);
                localStorage.setItem('supabase_anon_key', supabaseAnonKey);
              }
            }
          } catch (cfgErr) {
            console.error('[Cloud Persist] Lỗi nạp /api/system?action=supabase-config:', cfgErr);
          }
        }

        if (!supabaseUrl || !supabaseAnonKey) {
          throw new Error('Chưa cấu hình kết nối Supabase (SUPABASE_URL / KEY) nên không thể lưu dữ liệu lên Cloud!');
        }

        const restUrl = (method === 'PATCH' || method === 'DELETE')
          ? `${supabaseUrl}/rest/v1/${supabaseTable}?id=eq.${encodeURIComponent(id)}`
          : `${supabaseUrl}/rest/v1/${supabaseTable}`;

        const res = await fetch(restUrl, {
          method,
          headers: {
            'apikey': supabaseAnonKey,
            'Authorization': `Bearer ${supabaseAnonKey}`,
            'Content-Type': 'application/json',
            'Prefer': 'return=representation'
          },
          body: method === 'DELETE' ? undefined : JSON.stringify(payload)
        });

        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          let errJson = null;
          try { errJson = JSON.parse(errText); } catch (e) {}
          console.error(`[Cloud Persist] Lỗi REST ${method} Supabase:`, { status: res.status, body: errText });
          const msg = errJson?.message || errText || `HTTP ${res.status}`;
          const e = new Error(msg);
          e.code = errJson?.code;
          throw e;
        }

        const rows = await res.json().catch(() => []);
        if (!Array.isArray(rows) || rows.length === 0) {
          throw new Error(`Supabase không xác nhận ghi dữ liệu (${method} trả về 0 dòng). Kiểm tra quyền RLS hoặc ID bản ghi!`);
        }
        return method === 'DELETE' ? { deletedId: rows[0]?.id ?? id } : rows[0];
      }

      async function inlineToggleFeatured(id) {
        const p = propertyData.find(item => String(item.id) === String(id));
        if (!p) return;
        const prevVal = p.is_featured;
        const prevAt = p.featured_at;
        const nextVal = !(p.is_featured === true || p.is_featured === 'true');
        const nextAt = nextVal ? new Date().toISOString() : null;
        try {
          await persistAdminPropertyToCloud('PATCH', p.id, { is_featured: nextVal, featured_at: nextAt });
          p.is_featured = nextVal;
          p.featured_at = nextAt;
          savePropertyDataToStorage();
          renderAdminTable();
          if (typeof renderFeaturedProducts === 'function') renderFeaturedProducts(true);
          showToast(nextVal ? '⭐ Đã đánh dấu Tin Nổi Bật!' : 'Đã bỏ đánh dấu Tin Nổi Bật.', true);
          logSystemActivity('UPDATE', `${nextVal ? 'Bật' : 'Tắt'} nổi bật cho tin #${p.id}`);
        } catch (err) {
          p.is_featured = prevVal;
          p.featured_at = prevAt;
          console.error('[inlineToggleFeatured] Lỗi:', err);
          showToast('Lỗi cập nhật trạng thái Nổi bật lên Cloud: ' + (err?.message || err), false);
        }
      }
      window.inlineToggleFeatured = inlineToggleFeatured;

      async function approvePendingPrice(id, action) {
        try {
          const res = await fetch('/api/duyet-gia', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-admin-auth': 'true' },
            credentials: 'include',
            body: JSON.stringify({ property_id: id, action })
          });
          const json = await res.json();
          if (!res.ok || !json.success) throw new Error(json.error || 'Lỗi duyệt giá');
          showToast(action === 'approve' ? '✓ Đã duyệt và áp dụng giá mới!' : '✓ Đã từ chối giá mới.', true);
          await fetchAllAdminPropertiesFromSupabase();
        } catch (err) {
          showToast('Lỗi: ' + (err.message || err), false);
        }
      }
      window.approvePendingPrice = approvePendingPrice;

      function handleAdminLogout() {
        localStorage.removeItem('admin_login_session');
        try {
          document.cookie = 'admin_logged_in=; path=/; max-age=0';
        } catch (e) {}
        isAdminLoggedIn = false;
        logSystemActivity('AUTH', 'Quản trị viên đã đăng xuất.');
        showToast('Đã đăng xuất khỏi trang Quản trị!', true);
        handleLogoClick();
      }
      window.handleAdminLogout = handleAdminLogout;

      /* ==========================================
         ADMIN PROPERTY FORM (CREATE / EDIT / AI / DUPLICATES)
         ========================================== */

      function renderUploadedImagesPreviews() {
        const container = document.getElementById('realImagesPreviews');
        const hiddenImg = document.getElementById('formImg');
        if (hiddenImg) {
          hiddenImg.value = window.uploadedImagesList.length > 0 ? window.uploadedImagesList[0] : '';
        }
        if (!container) return;
        if (!window.uploadedImagesList || window.uploadedImagesList.length === 0) {
          container.innerHTML = '';
          return;
        }
        container.innerHTML = window.uploadedImagesList.map((src, idx) => `
          <div style="position: relative; border-radius: 10px; overflow: hidden; border: 2px solid ${idx === 0 ? 'var(--accent)' : 'var(--border)'}; background: var(--bg-secondary); aspect-ratio: 4/3;">
            <img src="${src}" alt="Ảnh ${idx + 1}" style="width: 100%; height: 100%; object-fit: cover; display: block;">
            ${idx === 0 ? '<span style="position: absolute; top: 4px; left: 4px; background: var(--accent); color: #fff; font-size: 9px; font-weight: 800; padding: 2px 6px; border-radius: 4px;">⭐ BÌA</span>' : ''}
            <button type="button" onclick="removeUploadedImage(${idx})" style="position: absolute; top: 4px; right: 4px; width: 22px; height: 22px; border-radius: 50%; border: none; background: rgba(239,68,68,0.9); color: #fff; font-weight: 800; cursor: pointer; display: flex; align-items: center; justify-content: center; font-size: 13px; line-height: 1;">×</button>
            <div style="position: absolute; bottom: 0; left: 0; right: 0; background: rgba(0,0,0,0.65); color: #fff; font-size: 10px; padding: 3px 6px; display: flex; justify-content: space-between; align-items: center;">
              <button type="button" onclick="moveAdminImage(${idx}, -1)" ${idx === 0 ? 'disabled' : ''} style="background: none; border: none; color: #fff; cursor: pointer; opacity: ${idx === 0 ? 0.3 : 1};">◀</button>
              <span>${idx + 1}</span>
              <button type="button" onclick="moveAdminImage(${idx}, 1)" ${idx === window.uploadedImagesList.length - 1 ? 'disabled' : ''} style="background: none; border: none; color: #fff; cursor: pointer; opacity: ${idx === window.uploadedImagesList.length - 1 ? 0.3 : 1};">▶</button>
            </div>
          </div>
        `).join('');
      }
      window.renderUploadedImagesPreviews = renderUploadedImagesPreviews;

      function moveAdminImage(idx, dir) {
        const nextIdx = idx + dir;
        if (!window.uploadedImagesList || nextIdx < 0 || nextIdx >= window.uploadedImagesList.length) return;
        const [item] = window.uploadedImagesList.splice(idx, 1);
        window.uploadedImagesList.splice(nextIdx, 0, item);
        renderUploadedImagesPreviews();
      }
      window.moveAdminImage = moveAdminImage;

      function toggleFormFeaturedOptions(checked) {
        const grp = document.getElementById('formFeaturedLabelGroup');
        if (grp) grp.style.display = checked ? 'block' : 'none';
      }
      window.toggleFormFeaturedOptions = toggleFormFeaturedOptions;

      async function toggleFormSoldStatus(e) {
        if (e) e.preventDefault();
        const propId = document.getElementById('formPropId')?.value?.trim();
        if (!propId) {
          showToast('Vui lòng lưu tin trước khi đổi trạng thái Đã bán.', false);
          return;
        }
        const p = propertyData.find(item => String(item.id) === String(propId));
        if (!p) return;
        const nextSold = !(p.isSold === true || p.is_sold === true);
        const updatedAt = new Date().toISOString();
        try {
          await persistAdminPropertyToCloud('PATCH', p.id, { is_sold: nextSold, updated_at: updatedAt });
          p.isSold = nextSold;
          p.is_sold = nextSold;
          p.updated_at = updatedAt;
          const btn = document.getElementById('formSoldBtn');
          if (btn) {
            btn.textContent = nextSold ? '🟢 Mở bán lại' : 'Đánh dấu đã bán';
            btn.style.background = nextSold ? '#16a34a' : '#ef4444';
          }
          savePropertyDataToStorage();
          renderAdminTable();
          applyFilters();
          showToast(nextSold ? '🔴 Đã đánh dấu ĐÃ BÁN!' : '🟢 Đã mở bán lại sản phẩm!', true);
        } catch (err) {
          console.error('[toggleFormSoldStatus] Lỗi:', err);
          showToast('Lỗi cập nhật trạng thái Đã bán lên Cloud: ' + (err?.message || err), false);
        }
      }
      window.toggleFormSoldStatus = toggleFormSoldStatus;

      function showAdminForm(propId = null) {
        const adminPage = document.getElementById('adminPageWrapper');
        if (adminPage) adminPage.style.display = 'block';
        const homeWrapper = document.getElementById('homePageWrapper');
        if (homeWrapper) homeWrapper.style.display = 'none';
        const dSec = document.getElementById('adminDashboardSection');
        const sSec = document.getElementById('adminScanSection');
        const bSec = document.getElementById('adminBulkSection');
        const fSec = document.getElementById('adminFormSection');
        if (dSec) dSec.style.display = 'none';
        if (sSec) sSec.style.display = 'none';
        if (bSec) bSec.style.display = 'none';
        if (fSec) fSec.style.display = 'block';

        const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val ?? ''; };
        const formTitleEl = document.getElementById('adminFormTitle');
        const soldBtn = document.getElementById('formSoldBtn');
        const nguonPublishBtn = document.getElementById('btnNguonPublish');
        const chkReduced = document.getElementById('formIsPriceReduced');
        const oldPriceGroup = document.getElementById('oldPriceGroup');
        const chkFeatured = document.getElementById('formIsFeatured');

        const errBox = document.getElementById('aiAnalyzeErrorBox');
        if (errBox) {
          errBox.style.display = 'none';
          errBox.textContent = '';
        }

        if (!propId) {
          if (formTitleEl) formTitleEl.innerHTML = '📋 Đăng tin rao bán nhà phố';
          setVal('formPropId', '');
          setVal('formAddress', '');
          setVal('aiInputPrompt', '');
          setVal('formNoiDungTho', '');
          setVal('formBaiDangTho', '');
          setVal('formMaTk', '');
          setVal('ap_hn_fld', '');
          setVal('formLoaiViTri', 'hem_xe_hoi');
          setVal('ap_st_fld', '');
          setVal('ap_wd_fld', '');
          setVal('formArea', '');
          setVal('formWidth', '');
          setVal('formPrice', '');
          setVal('formOldPrice', '');
          setVal('formBedrooms', '3');
          setVal('formBathrooms', '3');
          setVal('formFloors', '3');
          setVal('formDirection', 'Không xác định');
          setVal('formLegal', 'Sổ hồng riêng');
          setVal('formTitle', '');
          setVal('formBadge', '');
          setVal('formDesc', '');
          if (chkReduced) chkReduced.checked = false;
          if (oldPriceGroup) oldPriceGroup.style.display = 'none';
          if (chkFeatured) chkFeatured.checked = false;
          toggleFormFeaturedOptions(false);
          setVal('formFeaturedLabel', '');
          window.uploadedImagesList = [];
          renderUploadedImagesPreviews();
          if (soldBtn) soldBtn.style.display = 'none';
          if (nguonPublishBtn) nguonPublishBtn.style.display = 'none';
        } else {
          const p = propertyData.find(item => String(item.id) === String(propId));
          if (!p) {
            showToast('Không tìm thấy tin cần sửa!', false);
            return;
          }
          if (formTitleEl) formTitleEl.innerHTML = `✏️ Chỉnh sửa tin #${escapeHtml(p.id)}`;
          setVal('formPropId', p.id);
          setVal('formAddress', p.address || '');
          setVal('aiInputPrompt', p.noi_dung_tho || '');
          setVal('formNoiDungTho', p.noi_dung_tho || '');
          setVal('formBaiDangTho', p.bai_dang_tho || '');
          setVal('formMaTk', p.ma_tk || '');
          setVal('ap_hn_fld', p.houseNumber || p.house_number || '');
          setVal('formLoaiViTri', p.loaiViTri || p.loai_vi_tri || 'hem_xe_hoi');
          setVal('ap_st_fld', p.street || '');
          setVal('ap_wd_fld', p.ward || '');
          setVal('formArea', p.area || '');
          setVal('formWidth', p.width || '');
          setVal('formPrice', p.price || '');
          const isReduced = !!(p.isPriceReduced || p.is_price_reduced);
          if (chkReduced) chkReduced.checked = isReduced;
          if (oldPriceGroup) oldPriceGroup.style.display = isReduced ? 'block' : 'none';
          setVal('formOldPrice', p.oldPrice || p.old_price || '');
          setVal('formBedrooms', p.bedrooms ?? 3);
          setVal('formBathrooms', p.bathrooms ?? 3);
          setVal('formFloors', p.floors ?? 3);
          setVal('formDirection', p.direction || 'Không xác định');
          setVal('formLegal', p.legal || 'Sổ hồng riêng');
          setVal('formTitle', p.title || '');
          setVal('formBadge', p.badge || '');
          const isFeatured = p.is_featured === true || p.is_featured === 'true';
          if (chkFeatured) chkFeatured.checked = isFeatured;
          toggleFormFeaturedOptions(isFeatured);
          setVal('formFeaturedLabel', p.featured_label || '');
          const isDraftWithRawCopied = (p.publish_status === 'draft' || p.publishStatus === 'draft') && p.noi_dung_tho && p.desc === p.noi_dung_tho;
          setVal('formDesc', isDraftWithRawCopied ? '' : (p.desc || ''));
          window.uploadedImagesList = cleanImageUrlsList(p.imgList && p.imgList.length ? p.imgList : p.img);
          renderUploadedImagesPreviews();

          if (soldBtn) {
            soldBtn.style.display = 'inline-flex';
            const sold = p.isSold === true || p.is_sold === true;
            soldBtn.textContent = sold ? '🟢 Mở bán lại' : 'Đánh dấu đã bán';
            soldBtn.style.background = sold ? '#16a34a' : '#ef4444';
          }
          if (nguonPublishBtn) {
            const isDraft = p.publish_status === 'draft' || p.publishStatus === 'draft';
            nguonPublishBtn.style.display = isDraft ? 'inline-flex' : 'none';
          }
        }
        dismissDuplicateNoticeBanner();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      window.showAdminForm = showAdminForm;

      function hideAdminForm(e) {
        if (e) e.preventDefault();
        const fSec = document.getElementById('adminFormSection');
        const dSec = document.getElementById('adminDashboardSection');
        if (fSec) fSec.style.display = 'none';
        if (dSec) dSec.style.display = 'block';
        renderAdminTable();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      window.hideAdminForm = hideAdminForm;

      function findFormDuplicates() {
        const currentId = document.getElementById('formPropId')?.value?.trim() || '';
        const candidate = {
          id: currentId || '__new__',
          title: document.getElementById('formTitle')?.value?.trim() || '',
          ward: document.getElementById('ap_wd_fld')?.value?.trim() || '',
          street: document.getElementById('ap_st_fld')?.value?.trim() || '',
          houseNumber: document.getElementById('ap_hn_fld')?.value?.trim() || '',
          area: parseFloat(document.getElementById('formArea')?.value) || 0,
          price: parseFloat(document.getElementById('formPrice')?.value) || 0
        };
        if (!candidate.ward && !candidate.title && !candidate.area) return [];
        const matches = [];
        for (const p of propertyData) {
          if (!p || (currentId && String(p.id) === String(currentId))) continue;
          const score = computePropertyPairScore(candidate, p);
          if (score >= 4) {
            matches.push({ property: p, score });
          }
        }
        return matches.sort((a, b) => b.score - a.score).slice(0, 5);
      }

      function checkFormDuplicatesRealtime() {
        const banner = document.getElementById('propDuplicateNoticeBanner');
        const listEl = document.getElementById('propDuplicateNoticeList');
        if (!banner || !listEl) return;
        const matches = findFormDuplicates();
        if (matches.length === 0) {
          banner.style.display = 'none';
          return;
        }
        banner.style.display = 'block';
        listEl.innerHTML = matches.map(m => `
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; background: var(--card-bg); border: 1px solid #fde68a; border-radius: 8px; padding: 8px 12px; font-size: 12.5px;">
            <div>
              <strong style="color: var(--primary);">#${escapeHtml(m.property.id)} - ${escapeHtml(m.property.title)}</strong>
              <div style="color: var(--text-muted); font-size: 11.5px;">Phường ${escapeHtml(m.property.ward || '?')} • ${m.property.area || '?'}m² • ${m.property.price || '?'} Tỷ</div>
            </div>
            <button type="button" onclick="showAdminForm('${m.property.id}')" style="background: #0284c7; color: #fff; border: none; padding: 4px 10px; border-radius: 6px; font-size: 11.5px; font-weight: 700; cursor: pointer; white-space: nowrap;">Mở sửa</button>
          </div>
        `).join('');
      }
      window.checkFormDuplicatesRealtime = checkFormDuplicatesRealtime;

      function dismissDuplicateNoticeBanner(e) {
        if (e) e.preventDefault();
        const banner = document.getElementById('propDuplicateNoticeBanner');
        if (banner) banner.style.display = 'none';
      }
      window.dismissDuplicateNoticeBanner = dismissDuplicateNoticeBanner;

      function openDuplicateConfirmModal(matches, saveStatus) {
        pendingDuplicateSaveStatus = saveStatus || 'published';
        pendingDuplicateTopMatchId = matches[0]?.property?.id || null;
        const modal = document.getElementById('duplicateConfirmModal');
        const body = document.getElementById('duplicateModalBody');
        const btnEdit = document.getElementById('btnEditExistingDuplicate');
        if (btnEdit) btnEdit.style.display = pendingDuplicateTopMatchId ? 'inline-flex' : 'none';
        if (body) {
          body.innerHTML = matches.map(m => `
            <div style="padding: 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg-secondary);">
              <div style="font-weight: 800; color: var(--primary); font-size: 14px; margin-bottom: 4px;">#${escapeHtml(m.property.id)} — ${escapeHtml(m.property.title)}</div>
              <div style="font-size: 12.5px; color: var(--text-dark);">
                📍 Phường ${escapeHtml(m.property.ward || '?')} ${m.property.street ? '• ' + escapeHtml(m.property.street) : ''} • 📐 ${m.property.area || '?'}m² • 💰 ${m.property.price || '?'} Tỷ
              </div>
            </div>
          `).join('');
        }
        if (modal) {
          modal.style.display = 'flex';
          modal.style.pointerEvents = 'auto';
          requestAnimationFrame(() => {
            modal.style.opacity = '1';
          });
        }
      }

      function closeDuplicateConfirmModal() {
        const modal = document.getElementById('duplicateConfirmModal');
        if (modal) {
          modal.style.opacity = '0';
          modal.style.pointerEvents = 'none';
          setTimeout(() => { modal.style.display = 'none'; }, 250);
        }
      }
      window.closeDuplicateConfirmModal = closeDuplicateConfirmModal;

      function openExistingDuplicateFromModal() {
        closeDuplicateConfirmModal();
        if (pendingDuplicateTopMatchId) {
          showAdminForm(pendingDuplicateTopMatchId);
        }
      }
      window.openExistingDuplicateFromModal = openExistingDuplicateFromModal;

      function forceSavePropertyFromModal() {
        closeDuplicateConfirmModal();
        executeSaveAdminProperty(pendingDuplicateSaveStatus, true);
      }
      window.forceSavePropertyFromModal = forceSavePropertyFromModal;

      async function executeSaveAdminProperty(publishStatus = 'published', skipDuplicateCheck = false) {
        const propId = document.getElementById('formPropId')?.value?.trim() || '';
        const existingProp = propId ? propertyData.find(item => String(item.id) === String(propId)) : null;
        const aiRawInput = document.getElementById('aiInputPrompt')?.value ?? '';
        const hiddenRawInput = document.getElementById('formNoiDungTho')?.value ?? '';
        const noiDungTho = aiRawInput !== '' ? aiRawInput : (hiddenRawInput !== '' ? hiddenRawInput : (existingProp?.noi_dung_tho || ''));
        const baiDangTho = document.getElementById('formBaiDangTho')?.value ?? (existingProp?.bai_dang_tho || '');
        const maTk = document.getElementById('formMaTk')?.value?.trim() || (existingProp?.ma_tk || '');

        let title = document.getElementById('formTitle')?.value?.trim() || '';
        let ward = document.getElementById('ap_wd_fld')?.value?.trim() || '';
        const area = parseFloat(document.getElementById('formArea')?.value) || 0;
        const width = parseFloat(document.getElementById('formWidth')?.value) || 0;
        const price = parseFloat(document.getElementById('formPrice')?.value) || 0;
        const isReduced = !!document.getElementById('formIsPriceReduced')?.checked;
        const oldPriceRaw = parseFloat(document.getElementById('formOldPrice')?.value);
        const oldPrice = isReduced && !isNaN(oldPriceRaw) && oldPriceRaw > 0 ? oldPriceRaw : null;
        const bedrooms = parseInt(document.getElementById('formBedrooms')?.value || '0', 10) || 0;
        const bathrooms = parseInt(document.getElementById('formBathrooms')?.value || '0', 10) || 0;
        const floors = parseInt(document.getElementById('formFloors')?.value || '0', 10) || 0;
        const direction = document.getElementById('formDirection')?.value || 'Không xác định';
        const legal = document.getElementById('formLegal')?.value?.trim() || 'Sổ hồng riêng';
        const badge = document.getElementById('formBadge')?.value?.trim() || '';
        const desc = document.getElementById('formDesc')?.value?.trim() || '';
        const houseNumber = document.getElementById('ap_hn_fld')?.value?.trim() || '';
        const street = document.getElementById('ap_st_fld')?.value?.trim() || '';
        const loaiViTri = document.getElementById('formLoaiViTri')?.value || 'hem_xe_hoi';
        const isFeatured = !!document.getElementById('formIsFeatured')?.checked;
        const featuredLabel = document.getElementById('formFeaturedLabel')?.value || '';

        if (publishStatus === 'draft') {
          if (!title && !noiDungTho && !ward) {
            showToast('Vui lòng nhập ít nhất Tiêu đề hoặc Dữ liệu thô để lưu bản nháp!', false);
            return;
          }
          if (!title) title = maTk ? `TIN ĐĂNG MỚI - ${maTk}` : 'BẢN NHÁP CHƯA PHÂN TÍCH';
          if (!ward) ward = 'Thủ Đức';
        } else {
          if (!ward || !title || !desc || price <= 0 || area <= 0) {
            showToast('Vui lòng điền đầy đủ: Phường/Xã, Diện tích (>0), Giá bán (>0), Tiêu đề và Mô tả (bấm Phân tích AI trước nếu chưa có mô tả)!', false);
            return;
          }
        }

        if (!propId && !skipDuplicateCheck && publishStatus === 'published') {
          const strongDups = findFormDuplicates().filter(m => m.score >= 6);
          if (strongDups.length > 0) {
            openDuplicateConfirmModal(strongDups, publishStatus);
            return;
          }
        }

        showToast('Đang lưu và đồng bộ lên Cloud...', true);
        const rawImgs = Array.isArray(window.uploadedImagesList) ? [...window.uploadedImagesList] : [];
        const finalImgs = [];
        for (const imgSrc of rawImgs) {
          if (typeof imgSrc === 'string' && imgSrc.startsWith('data:image/')) {
            const uploaded = await uploadBase64ToCloudinary(imgSrc);
            finalImgs.push(uploaded || imgSrc);
          } else if (imgSrc) {
            finalImgs.push(imgSrc);
          }
        }
        window.uploadedImagesList = finalImgs;
        renderUploadedImagesPreviews();

        const firstImg = finalImgs.length > 0 ? finalImgs[0] : (document.getElementById('formImg')?.value?.trim() || '');
        const addressParts = [houseNumber, street, ward ? (ward.toLowerCase().startsWith('phường') ? ward : `Phường ${ward}`) : '', 'TP. Thủ Đức, TP.HCM'].filter(Boolean);
        const nowIso = new Date().toISOString();

        const dbPayload = {
          title,
          price,
          price_text: `${price} Tỷ`,
          old_price: oldPrice,
          is_price_reduced: isReduced && oldPrice && price < oldPrice,
          price_updated_at: (isReduced && oldPrice && price < oldPrice) ? (existingProp?.price_updated_at || nowIso) : existingProp?.price_updated_at || null,
          ward,
          street,
          house_number: houseNumber,
          loai_vi_tri: loaiViTri,
          address: addressParts.join(', '),
          direction,
          floors,
          badge,
          img: firstImg,
          img_list: finalImgs,
          desc,
          noi_dung_tho: noiDungTho,
          bai_dang_tho: baiDangTho,
          area,
          width,
          bedrooms,
          bathrooms,
          legal,
          publish_status: publishStatus,
          published_at: publishStatus === 'published' ? (existingProp?.published_at || nowIso) : (existingProp?.published_at || null),
          is_featured: isFeatured,
          featured_at: isFeatured ? (existingProp?.featured_at || nowIso) : null,
          featured_label: isFeatured ? featuredLabel : '',
          updated_at: nowIso
        };
        if (maTk) dbPayload.ma_tk = maTk;

        try {
          let savedRow = null;
          if (propId) {
            savedRow = await persistAdminPropertyToCloud('PATCH', propId, dbPayload);
          } else {
            dbPayload.created_at = nowIso;
            dbPayload.views = 0;
            dbPayload.is_sold = false;
            savedRow = await persistAdminPropertyToCloud('POST', null, dbPayload);
          }

          if (!savedRow || !savedRow.id) {
            throw new Error('Máy chủ Supabase không trả về bản ghi đã lưu.');
          }

          const mapped = mapSupabasePropertyRow(savedRow);
          if (mapped) {
            const idx = propertyData.findIndex(item => String(item.id) === String(mapped.id));
            if (idx !== -1) propertyData[idx] = mapped;
            else propertyData.unshift(mapped);
            lastSavedPropertyId = mapped.id;
            const formIdEl = document.getElementById('formPropId');
            if (formIdEl) formIdEl.value = String(mapped.id);
          }

          isSupabaseConnected = true;
          updateCloudConnectionUI(true);
          savePropertyDataToStorage();
          renderAdminTable();
          applyFilters();
          if (typeof renderFeaturedProducts === 'function') renderFeaturedProducts(true);
          logSystemActivity(propId ? 'UPDATE' : 'CREATE', `${propId ? 'Cập nhật' : 'Đăng mới'} tin "${title.substring(0, 40)}" (${publishStatus})`);
          openSaveSuccessModal();
        } catch (err) {
          const errMsg = err?.message || String(err);
          console.error('[executeSaveAdminProperty] Lỗi lưu tin BĐS lên Supabase:', err);
          if (err?.code === '42501' || err?.code === 'RLS_POLICY_ERROR' || /row-level security|bị chặn bởi RLS/i.test(errMsg)) {
            await handleSupabaseRlsFixPrompt(errMsg);
          } else {
            showToast('Lỗi lưu tin (chưa lưu vào CSDL): ' + errMsg, false);
          }
        }
      }

      function saveAdminProperty(e) {
        if (e) e.preventDefault();
        executeSaveAdminProperty('published', false);
      }
      window.saveAdminProperty = saveAdminProperty;

      function saveAdminPropertyDraft(e) {
        if (e) e.preventDefault();
        executeSaveAdminProperty('draft', true);
      }
      window.saveAdminPropertyDraft = saveAdminPropertyDraft;

      function saveAdminPropertyNguonPublish(e) {
        if (e) e.preventDefault();
        executeSaveAdminProperty('published', false);
      }
      window.saveAdminPropertyNguonPublish = saveAdminPropertyNguonPublish;

      async function deleteAdminProperty(id) {
        const p = propertyData.find(item => String(item.id) === String(id));
        const confirmed = await showCustomConfirm(
          'Xóa Tin Đăng BĐS?',
          `Bạn có chắc chắn muốn xóa vĩnh viễn tin "${p?.title || '#' + id}" không?`,
          'Xóa vĩnh viễn',
          '#ef4444',
          '🗑️'
        );
        if (!confirmed) return;

        try {
          await persistAdminPropertyToCloud('DELETE', id, null);
          propertyData = propertyData.filter(item => String(item.id) !== String(id));
          savePropertyDataToStorage();
          renderAdminTable();
          applyFilters();
          if (typeof renderFeaturedProducts === 'function') renderFeaturedProducts(true);
          logSystemActivity('DELETE', `Đã xóa tin #${id} (${p?.title?.substring(0, 30) || ''})`);
          showToast('🗑️ Đã xóa tin đăng thành công!', true);
        } catch (err) {
          const errMsg = err?.message || String(err);
          console.error('[deleteAdminProperty] Lỗi xóa tin:', err);
          if (err?.code === '42501' || err?.code === 'RLS_POLICY_ERROR' || /row-level security|bị chặn bởi RLS/i.test(errMsg)) {
            await handleSupabaseRlsFixPrompt(errMsg);
          } else {
            showToast('Lỗi khi xóa tin: ' + errMsg, false);
          }
        }
      }
      window.deleteAdminProperty = deleteAdminProperty;

      async function analyzeRawDataAI(e) {
        if (e) e.preventDefault();
        const rawInput = document.getElementById('aiInputPrompt')?.value?.trim() || '';
        const errBox = document.getElementById('aiAnalyzeErrorBox');
        if (errBox) {
          errBox.style.display = 'none';
          errBox.textContent = '';
        }
        if (!rawInput) {
          showToast('Vui lòng dán thông tin thô vào ô trước khi phân tích AI!', false);
          return;
        }
        showToast('🤖 Đang phân tích dữ liệu thô bằng AI...', true);
        try {
          const localKey = localStorage.getItem('gemini_api_key') || '';
          const res = await fetch('/api/ai?action=analyze-raw', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rawInput, localKey })
          });
          const rawBody = await res.text();
          let data = null;
          try {
            data = JSON.parse(rawBody);
          } catch (parseErr) {
            throw new Error(`HTTP ${res.status} (${res.statusText}): Phản hồi không phải JSON hợp lệ — ${rawBody.slice(0, 300)}`);
          }
          if (!res.ok || data?.error) {
            throw new Error(`HTTP ${res.status}: ${data?.error || rawBody}`);
          }
          if (!data || !data.desc || !String(data.desc).trim()) {
            throw new Error('AI không trả về nội dung mô tả (desc rỗng). Vui lòng thử lại hoặc kiểm tra log server.');
          }

          const setVal = (id, val) => { const el = document.getElementById(id); if (el && val !== undefined && val !== null) el.value = val; };
          if (data.title) setVal('formTitle', String(data.title).toUpperCase());
          if (data.houseNumber !== undefined) setVal('ap_hn_fld', data.houseNumber);
          if (data.street !== undefined) setVal('ap_st_fld', data.street);
          if (data.ward) setVal('ap_wd_fld', data.ward);
          if (data.area) setVal('formArea', data.area);
          if (data.width) setVal('formWidth', data.width);
          if (data.price) setVal('formPrice', data.price);
          if (data.bedrooms !== undefined) setVal('formBedrooms', data.bedrooms);
          if (data.bathrooms !== undefined) setVal('formBathrooms', data.bathrooms);
          if (data.floors !== undefined) setVal('formFloors', String(data.floors));
          if (data.direction) setVal('formDirection', data.direction);
          if (data.legal) setVal('formLegal', data.legal);
          if (data.badge) setVal('formBadge', data.badge);
          setVal('formDesc', String(data.desc).replace(/<br\s*\/?>/gi, '\n').trim());
          checkFormDuplicatesRealtime();
          showToast('✨ AI đã bóc tách và điền biểu mẫu thành công!', true);
        } catch (err) {
          const errMsg = err?.message || String(err);
          console.error('[analyzeRawDataAI] Lỗi gọi AI:', err);
          if (errBox) {
            errBox.style.display = 'block';
            errBox.textContent = `❌ Lỗi phân tích AI (ô Mô tả giữ nguyên trống, không dùng text thô thay thế):\n${errMsg}`;
          }
          showToast('Lỗi phân tích AI: ' + errMsg, false);
        }
      }
      window.analyzeRawDataAI = analyzeRawDataAI;

      async function generateAIDescription(e) {
        if (e) e.preventDefault();
        const ward = document.getElementById('ap_wd_fld')?.value?.trim() || 'Thủ Đức';
        const street = document.getElementById('ap_st_fld')?.value?.trim() || '';
        const area = document.getElementById('formArea')?.value || '';
        const width = document.getElementById('formWidth')?.value || '';
        const floors = document.getElementById('formFloors')?.value || '3';
        const bedrooms = document.getElementById('formBedrooms')?.value || '3';
        const bathrooms = document.getElementById('formBathrooms')?.value || '3';
        const direction = document.getElementById('formDirection')?.value || 'Không xác định';
        const price = document.getElementById('formPrice')?.value || '';
        const legal = document.getElementById('formLegal')?.value || 'Sổ hồng riêng';

        const promptInput = `Hãy viết bài mô tả bất động sản chuẩn cấu trúc Thanh Trà BĐS (mục THÔNG SỐ & GIÁ BÁN: và HIỆN TRẠNG:, dùng gạch đầu dòng '-', không dùng HTML <br>, không dùng từ ngữ nhất/duy nhất, kết thúc bằng câu mời liên hệ xem nhà không ghi số điện thoại) cho thông số sau:\nPhường: ${ward}, Đường: ${street}, Diện tích: ${area}m2, Ngang: ${width}m, Số tầng: ${floors}, Phòng ngủ: ${bedrooms}, WC: ${bathrooms}, Hướng: ${direction}, Giá: ${price} tỷ, Pháp lý: ${legal}.`;
        showToast('✍️ Đang nhờ AI viết mô tả...', true);
        try {
          const localKey = localStorage.getItem('gemini_api_key') || '';
          const res = await fetch('/api/ai?action=generate-desc', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ promptInput, localKey })
          });
          const data = await res.json();
          if (!res.ok || data.error) throw new Error(data.error || 'Lỗi AI');
          const descEl = document.getElementById('formDesc');
          if (descEl && data.reply) {
            descEl.value = String(data.reply).replace(/<br\s*\/?>/gi, '\n').trim();
            showToast('✨ Đã tạo bài mô tả thành công!', true);
          }
        } catch (err) {
          showToast('Lỗi tạo mô tả AI: ' + (err.message || err), false);
        }
      }
      window.generateAIDescription = generateAIDescription;

      /* ==========================================
         SYSTEM STATUS, LOGS, REPORTS, INBOX & FACEBOOK
         ========================================== */

      function formatBytesHuman(bytes) {
        const b = Number(bytes) || 0;
        if (b < 1024) return b + ' B';
        if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
        if (b < 1024 * 1024 * 1024) return (b / (1024 * 1024)).toFixed(1) + ' MB';
        return (b / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
      }

      async function loadSystemStorageStatus() {
        const clEl = document.getElementById('directCloudinaryStat');
        const sbEl = document.getElementById('directSupabaseStat');
        const contentEl = document.getElementById('systemStorageContent');
        try {
          const res = await fetch('/api/system?action=system-status');
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const data = await res.json();
          const clUsed = formatBytesHuman(data.cloudinary?.storageUsedBytes || 0);
          const dbUsed = formatBytesHuman(data.supabase?.databaseSizeBytes || 0);
          const totalListings = data.supabase?.totalListings ?? propertyData.length;

          if (clEl) clEl.innerHTML = `<span style="color:#3b82f6;">☁️ ${clUsed}</span>`;
          if (sbEl) sbEl.innerHTML = `<span style="color:#10b981;">🗄️ ${dbUsed} (${totalListings} tin)</span>`;
          if (contentEl) {
            contentEl.innerHTML = `
              <div style="display: flex; flex-direction: column; gap: 10px; font-size: 12.5px;">
                <div style="padding: 8px 10px; border-radius: 8px; background: var(--bg-secondary);">
                  <div style="font-weight: 700; color: #3b82f6;">☁️ Cloudinary Media</div>
                  <div>Dung lượng ảnh: <strong>${clUsed}</strong></div>
                  <div>Credits: <strong>${data.cloudinary?.creditsUsed || 0} / ${data.cloudinary?.creditsLimit || '∞'}</strong></div>
                  ${data.cloudinary?.error ? `<div style="color:#ef4444; font-size:11px; margin-top:2px;">${escapeHtml(data.cloudinary.error)}</div>` : ''}
                </div>
                <div style="padding: 8px 10px; border-radius: 8px; background: var(--bg-secondary);">
                  <div style="font-weight: 700; color: #10b981;">🗄️ Supabase Database</div>
                  <div>Dung lượng DB: <strong>${dbUsed}</strong></div>
                  <div>Tổng số tin: <strong>${totalListings} tin</strong></div>
                  ${data.supabase?.error ? `<div style="color:#ef4444; font-size:11px; margin-top:2px;">${escapeHtml(data.supabase.error)}</div>` : ''}
                </div>
                <div style="font-size: 11px; color: var(--text-muted); text-align: right;">Kiểm tra lúc: ${new Date(data.checkedAt || Date.now()).toLocaleTimeString('vi-VN')}</div>
              </div>
            `;
          }
        } catch (err) {
          if (clEl) clEl.textContent = '☁️ Cloudinary';
          if (sbEl) sbEl.textContent = `🗄️ ${propertyData.length} tin`;
          if (contentEl) contentEl.innerHTML = `<div style="font-size: 12px; color: var(--text-muted);">Không thể tải chi tiết dung lượng (${escapeHtml(err.message)}).</div>`;
        }
      }
      window.loadSystemStorageStatus = loadSystemStorageStatus;

      function toggleSystemStoragePopup(e) {
        if (e) e.stopPropagation();
        const popup = document.getElementById('systemStoragePopup');
        if (!popup) return;
        const willOpen = popup.style.display === 'none' || !popup.style.display;
        popup.style.display = willOpen ? 'block' : 'none';
        if (willOpen) loadSystemStorageStatus();
        if (!storagePopupListenerAttached) {
          storagePopupListenerAttached = true;
          document.addEventListener('click', (ev) => {
            const pEl = document.getElementById('systemStoragePopup');
            const barEl = document.getElementById('directSystemStorageBar');
            if (pEl && pEl.style.display === 'block' && !pEl.contains(ev.target) && (!barEl || !barEl.contains(ev.target))) {
              pEl.style.display = 'none';
            }
          });
        }
      }
      window.toggleSystemStoragePopup = toggleSystemStoragePopup;

      function renderSystemLogs() {
        const container = document.getElementById('adminSystemLogsContainer');
        if (!container) return;
        let logs = [];
        try {
          logs = JSON.parse(localStorage.getItem('system_activity_logs') || '[]');
        } catch (e) {}
        if (!Array.isArray(logs) || logs.length === 0) {
          container.innerHTML = `<div style="padding: 20px; text-align: center; color: var(--text-muted);">Chưa có nhật ký hoạt động nào.</div>`;
          return;
        }
        container.innerHTML = logs.map(l => `
          <div style="padding: 8px 12px; border-radius: 8px; background: var(--bg-secondary); border: 1px solid var(--border); display: flex; justify-content: space-between; align-items: flex-start; gap: 10px;">
            <div>
              <span style="font-size: 10px; font-weight: 800; padding: 2px 6px; border-radius: 4px; background: rgba(249,115,22,0.12); color: #ea580c; margin-right: 6px;">${escapeHtml(l.type)}</span>
              <span style="color: var(--text-dark);">${escapeHtml(l.message)}</span>
            </div>
            <span style="font-size: 11px; color: var(--text-muted); white-space: nowrap;">${escapeHtml(l.time)}</span>
          </div>
        `).join('');
      }
      window.renderSystemLogs = renderSystemLogs;

      function switchPriceAnalysisTab(tab) {
        currentPriceAnalysisTab = tab || 'land';
        const btnMap = {
          land: 'adminPriceAnalysisTabLand',
          house: 'adminPriceAnalysisTabHouse',
          frontage: 'adminPriceAnalysisTabFrontage',
          alley_car: 'adminPriceAnalysisTabAlleyCar',
          alley_moto: 'adminPriceAnalysisTabAlleyMoto'
        };
        Object.keys(btnMap).forEach(k => {
          const btn = document.getElementById(btnMap[k]);
          if (!btn) return;
          if (k === currentPriceAnalysisTab) {
            btn.style.background = 'var(--primary)';
            btn.style.color = '#fff';
          } else {
            btn.style.background = 'transparent';
            btn.style.color = 'var(--text-dark)';
          }
        });
        renderPriceAnalysisTable(currentPriceAnalysisTab);
      }
      window.switchPriceAnalysisTab = switchPriceAnalysisTab;

      function renderPriceAnalysisTable(tab) {
        const tbody = document.getElementById('adminPriceAnalysisTableBody');
        if (!tbody) return;
        const filtered = propertyData.filter(p => {
          if (!p || p.isSold || p.is_sold) return false;
          if ((parseFloat(p.price) || 0) <= 0 || (parseFloat(p.area) || 0) <= 0 || !p.ward) return false;
          const floors = parseInt(p.floors) || 0;
          const viTri = p.loaiViTri || p.loai_vi_tri || 'hem_xe_hoi';
          if (tab === 'land') return floors === 0;
          if (tab === 'house') return floors > 0;
          if (tab === 'frontage') return viTri === 'mat_tien';
          if (tab === 'alley_car') return viTri === 'hem_xe_hoi' || viTri === 'hem';
          if (tab === 'alley_moto') return viTri === 'hem_xe_may';
          return true;
        });

        const byWard = new Map();
        filtered.forEach(p => {
          const w = p.ward.trim();
          const trPerM2 = (parseFloat(p.price) * 1000) / parseFloat(p.area);
          if (!byWard.has(w)) byWard.set(w, []);
          byWard.get(w).push(trPerM2);
        });

        const rows = [];
        byWard.forEach((vals, ward) => {
          const sum = vals.reduce((a, b) => a + b, 0);
          rows.push({
            ward,
            avg: sum / vals.length,
            min: Math.min(...vals),
            max: Math.max(...vals),
            count: vals.length
          });
        });
        rows.sort((a, b) => b.count - a.count || b.avg - a.avg);

        if (rows.length === 0) {
          tbody.innerHTML = `<tr><td colspan="5" style="padding: 20px; text-align: center; color: var(--text-muted);">Chưa đủ dữ liệu phân tích cho phân khúc này.</td></tr>`;
          return;
        }
        tbody.innerHTML = rows.map(r => `
          <tr style="border-bottom: 1px solid var(--border);">
            <td style="padding: 10px 16px; font-weight: 700;">Phường ${escapeHtml(r.ward)}</td>
            <td style="padding: 10px 16px; text-align: right; font-weight: 800; color: var(--accent);">${r.avg.toFixed(1)}</td>
            <td style="padding: 10px 16px; text-align: right;">${r.min.toFixed(1)}</td>
            <td style="padding: 10px 16px; text-align: right;">${r.max.toFixed(1)}</td>
            <td style="padding: 10px 16px; text-align: right; font-weight: 700;">${r.count}</td>
          </tr>
        `).join('');
      }

      function renderAdminReports() {
        const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = String(val); };
        setTxt('adminReportClock', new Date().toLocaleTimeString('vi-VN', { hour12: false }));

        const totalViews = propertyData.reduce((acc, p) => acc + (Number(p?.views) || 0), 0);
        setTxt('kpiValueViews', totalViews);

        let shares = { fb: 0, zalo: 0, copy: 0 };
        try {
          shares = JSON.parse(localStorage.getItem('local_shares') || '{"fb":0,"zalo":0,"copy":0}');
        } catch (e) {}
        const totalShares = (shares.fb || 0) + (shares.zalo || 0) + (shares.copy || 0);
        setTxt('kpiValueShares', totalShares);
        setTxt('kpiValueSharesBreakdown', `FB: ${shares.fb || 0} | Zalo: ${shares.zalo || 0} | Copy: ${shares.copy || 0}`);

        let leads = [];
        try { leads = JSON.parse(localStorage.getItem('contact_leads') || '[]'); } catch (e) {}
        const newLeads = leads.filter(l => l.status !== 'contacted').length;
        const contactedLeads = leads.length - newLeads;
        setTxt('kpiValueLeads', leads.length);
        const leadsBd = document.getElementById('kpiValueLeadsBreakdown');
        if (leadsBd) {
          leadsBd.innerHTML = `Mới: <span style="color: #ea580c; font-weight: 700;">${newLeads}</span> • Đã xử lý: <span style="color: #16a34a; font-weight: 700;">${contactedLeads}</span>`;
        }
        const conv = totalViews > 0 ? ((leads.length / totalViews) * 100).toFixed(1) + '%' : '0.0%';
        setTxt('kpiValueConversion', conv);

        const soldList = propertyData.filter(p => p && (p.isSold || p.is_sold));
        const soldRevenue = soldList.reduce((acc, p) => acc + (parseFloat(p.price) || 0), 0);
        setTxt('kpiValueTotalSold', soldList.length);
        setTxt('kpiValueEstimatedRevenue', `${Math.round(soldRevenue * 10) / 10} Tỷ`);

        const wardsEl = document.getElementById('adminReportWardsContainer');
        if (wardsEl) {
          const wardMap = new Map();
          propertyData.forEach(p => {
            if (!p || !p.ward) return;
            const w = p.ward.trim();
            wardMap.set(w, (wardMap.get(w) || 0) + 1);
          });
          const sortedWards = [...wardMap.entries()].sort((a, b) => b[1] - a[1]);
          const maxCount = sortedWards[0]?.[1] || 1;
          wardsEl.innerHTML = sortedWards.length === 0
            ? '<div style="color: var(--text-muted); text-align: center; padding: 20px;">Chưa có dữ liệu phân bổ phường.</div>'
            : sortedWards.map(([ward, count]) => {
              const pct = Math.max(4, Math.round((count / maxCount) * 100));
              return `
                <div>
                  <div style="display: flex; justify-content: space-between; font-size: 13px; font-weight: 700; margin-bottom: 5px;">
                    <span>Phường ${escapeHtml(ward)}</span>
                    <span style="color: var(--accent);">${count} căn</span>
                  </div>
                  <div style="width: 100%; height: 8px; background: var(--bg-secondary); border-radius: 99px; overflow: hidden;">
                    <div style="width: ${pct}%; height: 100%; background: linear-gradient(90deg, var(--primary), var(--accent)); border-radius: 99px;"></div>
                  </div>
                </div>
              `;
            }).join('');
        }

        renderSystemLogs();
        renderPriceAnalysisTable(currentPriceAnalysisTab);
      }
      window.renderAdminReports = renderAdminReports;

      function getInboxLeadsFromStorage() {
        try {
          const list = JSON.parse(localStorage.getItem('contact_leads') || '[]');
          return Array.isArray(list) ? list : [];
        } catch (e) {
          return [];
        }
      }

      function updateAdminInboxUnreadBadge() {
        const badge = document.getElementById('adminInboxUnreadBadge');
        if (!badge) return;
        const unread = getInboxLeadsFromStorage().filter(l => l.status !== 'contacted').length;
        badge.textContent = String(unread);
      }
      window.updateAdminInboxUnreadBadge = updateAdminInboxUnreadBadge;

      function filterInbox(filter = 'all') {
        currentInboxFilter = filter;
        const btnMap = { all: 'inboxFilterAll', new: 'inboxFilterNew', contacted: 'inboxFilterContacted' };
        Object.keys(btnMap).forEach(k => {
          const btn = document.getElementById(btnMap[k]);
          if (!btn) return;
          if (k === currentInboxFilter) {
            btn.style.background = 'var(--primary)';
            btn.style.color = '#fff';
          } else {
            btn.style.background = 'transparent';
            btn.style.color = 'var(--text-dark)';
          }
        });

        const container = document.getElementById('adminInboxContainer');
        if (!container) return;
        let leads = getInboxLeadsFromStorage();
        if (filter === 'new') leads = leads.filter(l => l.status !== 'contacted');
        else if (filter === 'contacted') leads = leads.filter(l => l.status === 'contacted');

        if (leads.length === 0) {
          container.innerHTML = `<div style="background: var(--card-bg); border: 1px solid var(--border); border-radius: 12px; padding: 36px; text-align: center; color: var(--text-muted); font-weight: 600;">Hiện chưa có thư tư vấn nào trong mục này.</div>`;
          return;
        }

        container.innerHTML = leads.map(l => {
          const isContacted = l.status === 'contacted';
          return `
            <div style="background: var(--card-bg); border: 1px solid ${isContacted ? 'var(--border)' : '#f97316'}; border-radius: 12px; padding: 18px 20px; box-shadow: var(--shadow); display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap;">
              <div style="flex: 1; min-width: 220px;">
                <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px;">
                  <strong style="font-size: 15px; color: var(--primary);">${escapeHtml(l.name || 'Khách hàng')}</strong>
                  <span style="font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 99px; background: ${isContacted ? '#dcfce7' : '#ffedd5'}; color: ${isContacted ? '#15803d' : '#c2410c'};">${isContacted ? '✓ Đã liên hệ' : '🔔 Mới'}</span>
                </div>
                <div style="font-size: 13.5px; margin-bottom: 6px;">📞 <a href="tel:${escapeHtml(l.phone)}" style="font-weight: 700; color: var(--accent); text-decoration: none;">${escapeHtml(l.phone)}</a> • <span style="color: var(--text-muted); font-size: 12px;">${escapeHtml(l.createdAtText || '')}</span></div>
                <div style="font-size: 13.5px; color: var(--text-dark); white-space: pre-wrap;">${escapeHtml(l.note || 'Không có ghi chú thêm.')}</div>
              </div>
              <div style="display: flex; gap: 8px;">
                <button type="button" onclick="toggleInboxLeadStatus('${l.id}')" style="padding: 8px 14px; border-radius: 8px; border: none; background: ${isContacted ? '#64748b' : '#16a34a'}; color: #fff; font-size: 12.5px; font-weight: 700; cursor: pointer;">${isContacted ? 'Đánh dấu chưa xử lý' : '✓ Đã liên hệ'}</button>
                <button type="button" onclick="deleteInboxLead('${l.id}')" style="padding: 8px 12px; border-radius: 8px; border: none; background: #ef4444; color: #fff; font-size: 12.5px; font-weight: 700; cursor: pointer;">🗑️</button>
              </div>
            </div>
          `;
        }).join('');
      }
      window.filterInbox = filterInbox;

      function toggleInboxLeadStatus(id) {
        const leads = getInboxLeadsFromStorage();
        const item = leads.find(l => String(l.id) === String(id));
        if (!item) return;
        item.status = item.status === 'contacted' ? 'new' : 'contacted';
        localStorage.setItem('contact_leads', JSON.stringify(leads));
        updateAdminInboxUnreadBadge();
        filterInbox(currentInboxFilter);
      }
      window.toggleInboxLeadStatus = toggleInboxLeadStatus;

      function deleteInboxLead(id) {
        const leads = getInboxLeadsFromStorage().filter(l => String(l.id) !== String(id));
        localStorage.setItem('contact_leads', JSON.stringify(leads));
        updateAdminInboxUnreadBadge();
        filterInbox(currentInboxFilter);
        showToast('Đã xóa liên hệ khỏi hộp thư!', true);
      }
      window.deleteInboxLead = deleteInboxLead;

      function buildRandomFbCaption(p) {
        if (!p) return '';
        const intros = ['🔥 BÁN NHANH TÀI SẢN ĐẸP THỦ ĐỨC', '🏡 CƠ HỘI SỞ HỮU NHÀ PHỐ CHÍNH CHỦ', '✨ HÀNG TUYỂN VỊ TRÍ ĐẮC ĐỊA TP. THỦ ĐỨC'];
        const intro = intros[Math.floor(Math.random() * intros.length)];
        const addr = getPublicDisplayAddress(p);
        return `${intro}\n📌 ${p.title || ''}\n📍 Vị trí: ${addr}\n📐 Diện tích: ${p.area || '?'}m² • 🏢 ${formatFloors(p.floors)}\n💰 Giá chỉ: ${p.priceText || (p.price + ' Tỷ')}\n\n${p.desc || ''}\n\n📞 Liên hệ xem nhà trực tiếp: 0854.100.036 (Thanh Trà BĐS)`;
      }

      async function openFacebookPublishModal(propId) {
        const p = propertyData.find(item => String(item.id) === String(propId));
        if (!p) return;
        currentFbModalPropId = p.id;
        const modal = document.getElementById('facebookPublishModal');
        const imgEl = document.getElementById('fbModalProdImg');
        const titleEl = document.getElementById('fbModalProdTitle');
        const subEl = document.getElementById('fbModalProdSub');
        const capEl = document.getElementById('fbModalCaption');
        const imgsWrap = document.getElementById('fbModalImagesWrapper');
        const pagesListEl = document.getElementById('fbModalCheckboxPagesList');
        const statusPanel = document.getElementById('fbModalStatusPanel');
        const delayCont = document.getElementById('fbModalDelayContainer');

        const imgs = cleanImageUrlsList(p.imgList && p.imgList.length ? p.imgList : p.img);
        if (imgEl) imgEl.src = imgs[0] || '';
        if (titleEl) titleEl.textContent = p.title || 'Sản phẩm BĐS';
        if (subEl) subEl.textContent = `${p.ward ? 'Phường ' + p.ward + ' • ' : ''}${p.area || '?'}m² • ${p.price || '?'} Tỷ`;
        if (capEl) capEl.value = buildRandomFbCaption(p);
        if (statusPanel) { statusPanel.style.display = 'none'; statusPanel.innerHTML = ''; }
        if (delayCont) delayCont.style.display = 'none';

        if (imgsWrap) {
          imgsWrap.innerHTML = imgs.slice(0, 8).map((src, i) => `
            <label style="position: relative; cursor: pointer; display: block; border-radius: 6px; overflow: hidden; border: 1px solid var(--border); aspect-ratio: 4/3;">
              <input type="checkbox" class="fb-img-chk" value="${escapeHtml(src)}" ${i < 4 ? 'checked' : ''} style="position: absolute; top: 4px; left: 4px; z-index: 2; width: 16px; height: 16px; accent-color: #1877f2;">
              <img src="${escapeHtml(src)}" style="width: 100%; height: 100%; object-fit: cover; display: block;">
            </label>
          `).join('') || '<div style="grid-column: 1/-1; font-size: 12px; color: var(--text-muted);">Không có hình ảnh.</div>';
        }

        if (pagesListEl) {
          pagesListEl.innerHTML = '<div style="font-size: 12.5px; color: var(--text-muted);">Đang tải danh sách Fanpage...</div>';
        }

        if (modal) {
          modal.style.display = 'flex';
          modal.style.pointerEvents = 'auto';
          modal.classList.add('open');
          requestAnimationFrame(() => { modal.style.opacity = '1'; });
        }

        try {
          const res = await fetch('/api/facebook?action=list-pages');
          const pages = await res.json();
          fbPagesCache = Array.isArray(pages) ? pages : [];
          if (!pagesListEl) return;
          if (fbPagesCache.length === 0) {
            pagesListEl.innerHTML = '<div style="font-size: 12.5px; color: var(--text-muted);">Chưa có Fanpage nào được kết nối trong hệ thống.</div>';
            return;
          }
          pagesListEl.innerHTML = fbPagesCache.map(pg => `
            <label style="display: flex; align-items: center; gap: 10px; cursor: pointer; font-size: 13px; font-weight: 600;">
              <input type="checkbox" class="fb-page-chk" value="${escapeHtml(pg.page_id)}" data-name="${escapeHtml(pg.page_name)}" onchange="updateFbDelayVisibility()" style="width: 16px; height: 16px; accent-color: #1877f2;">
              <span>${escapeHtml(pg.page_name)} <small style="color: var(--text-muted);">(${escapeHtml(pg.page_id)})</small></span>
            </label>
          `).join('');
        } catch (err) {
          if (pagesListEl) pagesListEl.innerHTML = `<div style="color: #ef4444; font-size: 12px;">Lỗi tải danh sách Fanpage: ${escapeHtml(err.message)}</div>`;
        }
      }
      window.openFacebookPublishModal = openFacebookPublishModal;

      function updateFbDelayVisibility() {
        const checkedCount = document.querySelectorAll('#fbModalCheckboxPagesList .fb-page-chk:checked').length;
        const delayCont = document.getElementById('fbModalDelayContainer');
        if (delayCont) delayCont.style.display = checkedCount > 1 ? 'flex' : 'none';
      }
      window.updateFbDelayVisibility = updateFbDelayVisibility;

      function closeFacebookPublishModal() {
        const modal = document.getElementById('facebookPublishModal');
        if (modal) {
          modal.style.opacity = '0';
          modal.style.pointerEvents = 'none';
          modal.classList.remove('open');
          setTimeout(() => { modal.style.display = 'none'; }, 250);
        }
      }
      window.closeFacebookPublishModal = closeFacebookPublishModal;

      function regenerateFacebookCaption() {
        const p = propertyData.find(item => String(item.id) === String(currentFbModalPropId));
        const capEl = document.getElementById('fbModalCaption');
        if (p && capEl) {
          capEl.value = buildRandomFbCaption(p);
          showToast('🔄 Đã tạo mẫu caption mới!', true);
        }
      }
      window.regenerateFacebookCaption = regenerateFacebookCaption;

      async function submitFacebookPosts() {
        const p = propertyData.find(item => String(item.id) === String(currentFbModalPropId));
        const caption = document.getElementById('fbModalCaption')?.value?.trim() || '';
        const selectedPages = Array.from(document.querySelectorAll('#fbModalCheckboxPagesList .fb-page-chk:checked')).map(el => ({
          page_id: el.value,
          page_name: el.getAttribute('data-name') || 'Fanpage'
        }));
        const selectedImgs = Array.from(document.querySelectorAll('#fbModalImagesWrapper .fb-img-chk:checked')).map(el => el.value).slice(0, 4);
        const delaySec = Math.max(0, parseInt(document.getElementById('fbModalDelayHours')?.value || '2', 10) || 0);
        const statusPanel = document.getElementById('fbModalStatusPanel');
        const submitBtn = document.getElementById('btnFacebookPublishSubmit');

        if (!caption) {
          showToast('Vui lòng nhập nội dung bài đăng!', false);
          return;
        }
        if (selectedPages.length === 0) {
          showToast('Vui lòng chọn ít nhất một Fanpage để đăng!', false);
          return;
        }
        if (submitBtn) submitBtn.disabled = true;
        if (statusPanel) {
          statusPanel.style.display = 'block';
          statusPanel.style.background = 'var(--bg-secondary)';
          statusPanel.innerHTML = '<div>⏳ Đang tiến hành đăng bài lên Facebook...</div>';
        }

        for (let i = 0; i < selectedPages.length; i++) {
          const pg = selectedPages[i];
          if (i > 0 && delaySec > 0) {
            await new Promise(r => setTimeout(r, delaySec * 1000));
          }
          try {
            const res = await fetch('/api/facebook?action=post', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                page_id: pg.page_id,
                page_name: pg.page_name,
                caption,
                image_urls: selectedImgs,
                product_id: p?.id || '',
                product_name: p?.title || ''
              })
            });
            const json = await res.json();
            if (!res.ok || !json.success) throw new Error(json.error || 'Lỗi đăng Facebook');
            if (statusPanel) statusPanel.innerHTML += `<div style="color:#16a34a; font-weight:700;">✓ ${escapeHtml(pg.page_name)}: Đăng thành công!</div>`;
          } catch (err) {
            if (statusPanel) statusPanel.innerHTML += `<div style="color:#ef4444; font-weight:700;">✕ ${escapeHtml(pg.page_name)}: ${escapeHtml(err.message)}</div>`;
          }
        }
        if (submitBtn) submitBtn.disabled = false;
        showToast('Hoàn tất quá trình đăng Facebook!', true);
      }
      window.submitFacebookPosts = submitFacebookPosts;

      /* ==========================================
         HOMEPAGE TABS, FILTERS, PRODUCT MODAL, MARKET TABLE, CONTACT & AI CHATBOX
         ========================================== */

      function switchHomeTab(tab) {
        currentHomeTab = tab || 'all';
        ['all', 'new', 'discount', 'views'].forEach(t => {
          const btn = document.getElementById('homeTab_' + t);
          if (!btn) return;
          const active = t === currentHomeTab;
          btn.classList.toggle('active', active);
          btn.style.background = active ? 'var(--primary)' : 'transparent';
          btn.style.color = active ? '#fff' : 'var(--text-dark)';
        });
        applyFilters();
      }
      window.switchHomeTab = switchHomeTab;

      function resetAllFilters() {
        const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
        setVal('mainSearchKeyword', '');
        setVal('filterKeyword', '');
        setVal('filterWard', 'all');
        setVal('filterDirection', 'all');
        setVal('filterAreaMin', '');
        setVal('filterAreaMax', '');
        setVal('filterFloorsMin', '');
        setVal('filterFloorsMax', '');
        setVal('filterStreet', '');
        setVal('filterPriceMin', '');
        setVal('filterPriceMax', '');
        applyFilters();
      }
      window.resetAllFilters = resetAllFilters;

      function setupHomepageFilterListeners() {
        const changeIds = ['filterWard', 'filterDirection'];
        const inputIds = ['filterAreaMin', 'filterAreaMax', 'filterFloorsMin', 'filterFloorsMax', 'filterStreet', 'filterPriceMin', 'filterPriceMax'];
        changeIds.forEach(id => document.getElementById(id)?.addEventListener('change', () => applyFilters()));
        inputIds.forEach(id => document.getElementById(id)?.addEventListener('input', () => applyFilters()));
        document.getElementById('btnSearchSubmit')?.addEventListener('click', () => applyFilters());
        document.getElementById('btnApplyFilters')?.addEventListener('click', () => applyFilters());
        document.getElementById('btnResetFilters')?.addEventListener('click', () => resetAllFilters());
      }
      setupHomepageFilterListeners();

      function toggleMarketPriceRows() {
        marketPriceExpanded = !marketPriceExpanded;
        renderPublicMarketPriceTable();
      }
      window.toggleMarketPriceRows = toggleMarketPriceRows;

      function renderPublicMarketPriceTable() {
        const tbody = document.getElementById('publicMarketPriceTableBody');
        const loadMoreCont = document.getElementById('marketPriceLoadMoreContainer');
        const btnMore = document.getElementById('btnMarketPriceLoadMore');
        if (!tbody) return;

        const map = new Map();
        propertyData.forEach(p => {
          if (!p || p.isSold || p.is_sold) return;
          const isPub = p.publish_status === 'published' || p.publishStatus === 'published';
          if (!isPub) return;
          const price = parseFloat(p.price) || 0;
          const area = parseFloat(p.area) || 0;
          const ward = (p.ward || '').trim();
          if (price <= 0 || area <= 0 || !ward) return;
          const rate = (price * 1000) / area;
          if (!map.has(ward)) map.set(ward, []);
          map.get(ward).push(rate);
        });

        const rows = [];
        map.forEach((vals, ward) => {
          const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
          rows.push({ ward, avg, min: Math.min(...vals), max: Math.max(...vals), count: vals.length });
        });
        rows.sort((a, b) => b.count - a.count || b.avg - a.avg);

        if (rows.length === 0) {
          tbody.innerHTML = '<tr><td colspan="4" style="padding: 24px; text-align: center; color: var(--text-muted);">Đang cập nhật dữ liệu giá thị trường...</td></tr>';
          if (loadMoreCont) loadMoreCont.style.display = 'none';
          return;
        }

        const visible = marketPriceExpanded ? rows : rows.slice(0, 6);
        tbody.innerHTML = visible.map(r => `
          <tr style="border-bottom: 1px solid var(--border);">
            <td style="padding: 14px 16px; font-weight: 700; color: var(--primary);">Phường ${escapeHtml(r.ward)}</td>
            <td style="padding: 14px 16px; text-align: right; font-weight: 800; color: var(--accent);">${r.avg.toFixed(1)} tr/m²</td>
            <td style="padding: 14px 16px; text-align: right; color: var(--text-muted);">${r.min.toFixed(1)} - ${r.max.toFixed(1)} tr/m²</td>
            <td style="padding: 14px 16px; text-align: right; font-weight: 700;">${r.count} tin</td>
          </tr>
        `).join('');

        if (loadMoreCont && btnMore) {
          if (rows.length > 6) {
            loadMoreCont.style.display = 'flex';
            btnMore.textContent = marketPriceExpanded ? 'Thu gọn danh sách phường ▲' : `Xem thêm ${rows.length - 6} phường khác ▼`;
          } else {
            loadMoreCont.style.display = 'none';
          }
        }
      }
      window.renderPublicMarketPriceTable = renderPublicMarketPriceTable;

      function closeProductModal() {
        const modal = document.getElementById('propertyModal');
        if (modal) {
          modal.classList.remove('open');
          modal.style.pointerEvents = 'none';
          document.body.style.overflow = '';
        }
      }
      window.closeProductModal = closeProductModal;

      function openProductModal(id, event) {
        if (event && (event.ctrlKey || event.metaKey || event.shiftKey || event.button === 1)) {
          return;
        }
        if (event) {
          event.preventDefault();
          event.stopPropagation();
        }
        const p = propertyData.find(item => String(item.id) === String(id));
        if (!p) return;

        currentModalProperty = p;
        const imgs = cleanImageUrlsList(p.imgList && p.imgList.length ? p.imgList : p.img);
        currentModalImgList = imgs.length > 0 ? imgs : ['https://images.unsplash.com/photo-1564013799912-8581894dff3e?auto=format&fit=crop&w=800&q=80'];
        currentModalImgIndex = 0;

        // Track property view once per session
        const sessKey = `viewed_prop_${p.id}`;
        if (!sessionStorage.getItem(sessKey)) {
          sessionStorage.setItem(sessKey, '1');
          p.views = (Number(p.views) || 0) + 1;
          try {
            const localViews = JSON.parse(localStorage.getItem('local_property_views') || '{}');
            localViews[p.id] = p.views;
            localStorage.setItem('local_property_views', JSON.stringify(localViews));
          } catch (e) {}
          if (supabaseUrl && supabaseAnonKey && supabaseHasViewsColumn) {
            fetch(`${supabaseUrl}/rest/v1/${supabaseTable}?id=eq.${p.id}`, {
              method: 'PATCH',
              headers: {
                'apikey': supabaseAnonKey,
                'Authorization': `Bearer ${supabaseAnonKey}`,
                'Content-Type': 'application/json',
                'Prefer': 'return=minimal'
              },
              body: JSON.stringify({ views: p.views })
            }).catch(() => {});
          }
        }

        const setTxt = (elId, txt) => { const el = document.getElementById(elId); if (el) el.textContent = txt; };
        setTxt('mTitle', p.title || 'Chi tiết bất động sản');
        const addrEl = document.getElementById('mAddress');
        if (addrEl) {
          addrEl.innerHTML = `<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg> ${escapeHtml(getPublicDisplayAddress(p))}`;
        }
        const mPriceEl = document.getElementById('mPrice');
        if (mPriceEl) {
          const twoDaysMs = 2 * 24 * 60 * 60 * 1000;
          const redTime = p.priceUpdatedAt || p.price_updated_at ? new Date(p.priceUpdatedAt || p.price_updated_at).getTime() : 0;
          const isReduced = (p.isPriceReduced || p.is_price_reduced) && p.oldPrice && p.price < p.oldPrice && redTime > 0 && (Date.now() - redTime) <= twoDaysMs;
          mPriceEl.innerHTML = isReduced
            ? `<span style="text-decoration:line-through; color:rgba(255,255,255,0.65); font-size:0.75em; margin-right:6px;">${p.oldPrice} Tỷ</span>${p.price} Tỷ`
            : (p.priceText || `${p.price || 0} Tỷ`);
        }

        setTxt('mArea', p.area ? `${p.area} m²` : 'Đang cập nhật');
        setTxt('mWidth', p.width ? `${p.width} m` : 'Đang cập nhật');
        setTxt('mFloors', formatFloors(p.floors));
        setTxt('mBedrooms', `${p.bedrooms || 0} PN`);
        setTxt('mBathrooms', `${p.bathrooms || 0} WC`);
        setTxt('mDirection', p.direction || 'Không xác định');
        setTxt('mLegal', p.legal || 'Sổ hồng riêng');
        setTxt('mDescText', p.desc || 'Thông tin chi tiết đang được cập nhật...');

        const zaloEl = document.getElementById('mZaloLink');
        if (zaloEl) {
          const msg = `Xin chào Thanh Trà BĐS, tôi muốn nhận thông tin chi tiết căn: "${p.title}" (Mã #${p.id})`;
          zaloEl.href = `https://zalo.me/0854100036?text=${encodeURIComponent(msg)}`;
        }

        const prevBtn = document.getElementById('modalPrevBtn');
        const nextBtn = document.getElementById('modalNextBtn');
        if (prevBtn) prevBtn.style.display = currentModalImgList.length > 1 ? 'flex' : 'none';
        if (nextBtn) nextBtn.style.display = currentModalImgList.length > 1 ? 'flex' : 'none';

        const dotsCont = document.getElementById('modalDotsContainer');
        if (dotsCont) {
          dotsCont.innerHTML = currentModalImgList.length > 1
            ? currentModalImgList.map((_, idx) => `<button type="button" class="modal-dot" onclick="setModalImgIndex(${idx})" style="width:8px; height:8px; border-radius:50%; border:none; padding:0; cursor:pointer; background:rgba(255,255,255,0.5); transition:all 0.2s;"></button>`).join('')
            : '';
        }

        const thumbsRow = document.getElementById('modalThumbnailsRow');
        if (thumbsRow) {
          thumbsRow.style.display = currentModalImgList.length > 1 ? 'flex' : 'none';
          thumbsRow.innerHTML = currentModalImgList.map((src, idx) => `
            <img src="${escapeHtml(getOptimizedCloudinaryUrl(src, 140, 100, false))}" class="modal-thumb-item" onclick="setModalImgIndex(${idx})" style="width:68px; height:50px; object-fit:cover; border-radius:6px; cursor:pointer; border:2px solid transparent; flex-shrink:0; transition:all 0.2s;">
          `).join('');
        }

        updateModalGalleryUI();

        const modal = document.getElementById('propertyModal');
        if (modal) {
          modal.classList.add('open');
          modal.style.pointerEvents = 'auto';
          document.body.style.overflow = 'hidden';
        }
      }
      window.openProductModal = openProductModal;

      (function setupProductModalEvents() {
        const modal = document.getElementById('propertyModal');
        const closeBtn = document.getElementById('modalCloseBtn');
        const shareBtn = document.getElementById('modalShareBtn');
        const dlBtn = document.getElementById('modalDownloadImageBtn');

        if (closeBtn) closeBtn.addEventListener('click', closeProductModal);
        if (modal) {
          modal.addEventListener('click', (e) => {
            if (e.target === modal) closeProductModal();
          });
        }
        if (shareBtn) {
          shareBtn.addEventListener('click', () => {
            if (currentModalProperty) copyShareLink(currentModalProperty.id);
          });
        }
        if (dlBtn) {
          dlBtn.addEventListener('click', async () => {
            if (!currentModalProperty) return;
            const modalCard = document.querySelector('#propertyModal .modal-card');
            if (!modalCard) return;
            showToast('📸 Đang tạo ảnh tin đăng...', true);
            try {
              const h2c = await loadHtml2Canvas();
              const canvas = await h2c(modalCard, { useCORS: true, allowTaint: false, scale: 2, logging: false });
              const a = document.createElement('a');
              a.download = `thanh-tra-bds-${currentModalProperty.id}.png`;
              a.href = canvas.toDataURL('image/png');
              a.click();
              showToast('✓ Đã tải ảnh tin đăng thành công!', true);
            } catch (err) {
              showToast('Không thể chụp ảnh tự động trên trình duyệt này.', false);
            }
          });
        }
      })();

      function handleContactSubmit() {
        const nmEl = document.getElementById('cl_nm_fld');
        const phEl = document.getElementById('cl_ph_fld');
        const ntEl = document.getElementById('cl_nt_fld');
        const name = nmEl?.value?.trim() || '';
        const phone = phEl?.value?.trim() || '';
        const note = ntEl?.value?.trim() || '';

        if (!name || !phone) {
          showToast('Vui lòng nhập đầy đủ Họ tên và Số điện thoại!', false);
          return;
        }
        const leads = getInboxLeadsFromStorage();
        leads.unshift({
          id: Date.now(),
          name,
          phone,
          note,
          status: 'new',
          createdAtText: new Date().toLocaleString('vi-VN')
        });
        localStorage.setItem('contact_leads', JSON.stringify(leads));
        if (nmEl) nmEl.value = '';
        if (phEl) phEl.value = '';
        if (ntEl) ntEl.value = '';
        updateAdminInboxUnreadBadge();
        logSystemActivity('LEAD', `Khách hàng mới "${name}" (${phone}) đăng ký tư vấn.`);
        showToast('✓ Đã gửi yêu cầu! Thanh Trà BĐS sẽ liên hệ lại sớm nhất.', true);
      }
      window.handleContactSubmit = handleContactSubmit;

      (function setupHomeAiChatbox() {
        const aiChatTrigger = document.getElementById('aiChatTrigger');
        const aiChatWindow = document.getElementById('aiChatWindow');
        const btnAiClose = document.getElementById('btnAiClose');
        const btnAiConfigure = document.getElementById('btnAiConfigure');
        const chatAiKeySetup = document.getElementById('chatAiKeySetup');
        const chatAiPlayground = document.getElementById('chatAiPlayground');
        const btnActivateAi = document.getElementById('btnActivateAi');
        const chatAiMessages = document.getElementById('chatAiMessages');
        const chatInputField = document.getElementById('chatInputField');
        const btnSendMessage = document.getElementById('btnSendMessage');
        const chatSuggestions = document.getElementById('chatSuggestions');
        const aiServerButtons = document.querySelectorAll('#aiServerButtonsContainer .btn-ai-server');

        if (!aiChatTrigger || !aiChatWindow) return;

        let selectedServerMode = (localStorage.getItem('gemini_api_key') || 'auto').trim();
        const updateServerBtns = () => {
          aiServerButtons.forEach(btn => {
            btn.classList.toggle('active-btn', btn.getAttribute('data-server-mode') === selectedServerMode);
          });
        };
        aiServerButtons.forEach(btn => {
          btn.addEventListener('click', () => {
            selectedServerMode = btn.getAttribute('data-server-mode') || 'auto';
            updateServerBtns();
          });
        });
        updateServerBtns();

        aiChatTrigger.addEventListener('click', () => {
          aiChatWindow.classList.toggle('open');
          if (aiChatWindow.classList.contains('open') && chatAiMessages) {
            chatAiMessages.scrollTop = chatAiMessages.scrollHeight;
          }
        });
        if (btnAiClose) {
          btnAiClose.addEventListener('click', () => aiChatWindow.classList.remove('open'));
        }
        if (btnAiConfigure && chatAiPlayground && chatAiKeySetup) {
          btnAiConfigure.addEventListener('click', () => {
            chatAiPlayground.style.display = 'none';
            chatAiKeySetup.style.display = 'flex';
          });
        }
        if (btnActivateAi && chatAiPlayground && chatAiKeySetup) {
          btnActivateAi.addEventListener('click', () => {
            localStorage.setItem('gemini_api_key', selectedServerMode);
            chatAiKeySetup.style.display = 'none';
            chatAiPlayground.style.display = 'flex';
            showToast('✓ Đã kích hoạt máy chủ AI!', true);
          });
        }

        const appendChatBubble = (text, isUser) => {
          if (!chatAiMessages) return;
          const div = document.createElement('div');
          div.className = `chat-bubble ${isUser ? 'bubble-user' : 'bubble-bot'}`;
          if (isUser) {
            div.textContent = text;
          } else {
            let formatted = escapeHtml(text)
              .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
              .replace(/\n/g, '<br>')
              .replace(/(?:\[?Căn\s*#(\d+)\]?)/gi, (_, propId) =>
                `<a href="/chitiet?id=${propId}" onclick="openProductModal('${propId}', event)" style="display:inline-flex;align-items:center;gap:4px;padding:3px 8px;background:#fff3eb;color:#ea580c;border:1px solid #ffedd5;border-radius:6px;font-weight:700;font-size:12px;text-decoration:none;">🏡 Xem Căn #${propId}</a>`
              );
            div.innerHTML = formatted;
          }
          if (chatSuggestions && chatSuggestions.parentNode === chatAiMessages) {
            chatAiMessages.insertBefore(div, chatSuggestions);
          } else {
            chatAiMessages.appendChild(div);
          }
          chatAiMessages.scrollTop = chatAiMessages.scrollHeight;
        };

        const sendChatQuestion = async (question) => {
          const q = (question || '').trim();
          if (!q) return;
          appendChatBubble(q, true);
          const loader = document.createElement('div');
          loader.className = 'chat-bubble bubble-bot';
          loader.innerHTML = '<div class="typing-indicator"><div class="typing-dot"></div><div class="typing-dot"></div><div class="typing-dot"></div></div>';
          if (chatAiMessages) {
            if (chatSuggestions && chatSuggestions.parentNode === chatAiMessages) chatAiMessages.insertBefore(loader, chatSuggestions);
            else chatAiMessages.appendChild(loader);
            chatAiMessages.scrollTop = chatAiMessages.scrollHeight;
          }

          const activeProps = propertyData.filter(p => !p.isSold && !p.is_sold && (p.publish_status === 'published' || p.publishStatus === 'published')).slice(0, 40);
          const warehouseData = activeProps.map(p => `- [Căn #${p.id}]: ${p.title}. Giá: ${p.priceText || p.price + ' Tỷ'}, P.${p.ward}, ${p.area}m², ${p.floors} tầng, Hướng ${p.direction}.`).join('\n');
          const systemInstruction = `Bạn là Trợ lý AI của Thanh Trà BĐS tại TP. Thủ Đức (Hotline/Zalo: 0854.100.036). Trả lời ngắn gọn, lịch sự, chèn mã [Căn #ID] nếu giới thiệu căn phù hợp.`;

          try {
            const res = await fetch('/api/ai?action=chat', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                userQuestion: q,
                warehouseData,
                systemInstruction,
                localKey: localStorage.getItem('gemini_api_key') || 'auto'
              })
            });
            loader.remove();
            const data = await res.json();
            if (res.ok && data.reply) {
              appendChatBubble(data.reply, false);
            } else {
              appendChatBubble(data.error || 'Hiện trợ lý đang bận, anh/chị vui lòng gọi Hotline 0854.100.036 để được hỗ trợ ngay nhé!', false);
            }
          } catch (err) {
            loader.remove();
            appendChatBubble('Không thể kết nối máy chủ AI lúc này. Anh/chị vui lòng liên hệ Zalo/Hotline 0854.100.036 nhé!', false);
          }
        };

        if (btnSendMessage && chatInputField) {
          btnSendMessage.addEventListener('click', () => {
            const val = chatInputField.value;
            chatInputField.value = '';
            sendChatQuestion(val);
          });
          chatInputField.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
              const val = chatInputField.value;
              chatInputField.value = '';
              sendChatQuestion(val);
            }
          });
        }
        if (chatSuggestions) {
          chatSuggestions.addEventListener('click', (e) => {
            const btn = e.target.closest('.suggestion-pill');
            if (btn) sendChatQuestion(btn.getAttribute('data-question'));
          });
        }
      })();

  