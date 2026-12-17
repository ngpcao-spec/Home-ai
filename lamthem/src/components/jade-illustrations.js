const categories = new Set(['food', 'hotel', 'home', 'event', 'shop', 'handling', 'delivery',
  'education', 'pets', 'tourism', 'media', 'office', 'promotion']);

const examples = [
  ['food', /quán cà phê|nhà hàng|pha chế|phụ bếp|rửa bát|quán ăn/iu],
  ['hotel', /khách sạn|lễ tân|dọn phòng/iu],
  ['home', /tại nhà|dọn dẹp|ủi quần áo/iu],
  ['event', /sự kiện|âm thanh|ánh sáng/iu],
  ['shop', /bán hàng|thu ngân/iu],
  ['handling', /bốc xếp|chuyển nhà|đóng gói/iu],
  ['delivery', /giao hàng|giao đồ ăn|giao bưu kiện/iu],
  ['education', /giáo dục|gia sư|dạy học/iu],
  ['pets', /thú cưng|dắt chó/iu],
  ['tourism', /du lịch|du khách|phiên dịch/iu],
  ['media', /chụp ảnh|quay video|đa phương tiện/iu],
  ['office', /văn phòng|nhập liệu|hành chính/iu],
  ['promotion', /quảng bá|tờ rơi|hoạt náo/iu],
];

export function jadeCategory(category, label = '') {
  return categories.has(category) ? category : examples.find(([, pattern]) => pattern.test(label))?.[0];
}

export function jadeThumbnail(category, label) {
  const id = jadeCategory(category, label);
  return id ? '<img class="jade-thumbnail" src="./assets/studio-jade/' + id
    + '.webp" loading="lazy" decoding="async" alt="" width="72" height="72">' : '';
}

export function jadeMissionCover(category, label) {
  const id = jadeCategory(category, label);
  if (!id) return '';
  const file = id === 'food' ? 'cafe-cover' : id;
  return '<figure class="jade-mission-cover"><img src="./assets/studio-jade/' + file
    + '.webp" alt="" decoding="async" width="760" height="390"><figcaption>Hình minh họa</figcaption></figure>';
}
