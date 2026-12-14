const escapedCharacters = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
};

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => escapedCharacters[character]);
}

const wholeNumber = new Intl.NumberFormat('vi-VN');
const decimal = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export const vnd = amount => `${wholeNumber.format(amount)} đ`;
export const ratingText = rating => decimal.format(rating);
