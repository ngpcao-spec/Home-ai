const largestBigint = 9_223_372_036_854_775_807n;
const vnd = new Intl.NumberFormat('vi-VN');

export function parseHourlyMinimum(text) {
  const input = text.trim();
  if (!input) return { value: null };
  if (!/^(?:[0-9]+|[0-9]{1,3}(?:\.[0-9]{3})+)$/.test(input)) {
    return { error: 'Nhập số tiền nguyên từ 0 ₫ trở lên hoặc để trống.' };
  }
  const digits = input.replaceAll('.', '').replace(/^0+(?=[0-9])/, '');
  if (digits.length > 19 || BigInt(digits) > largestBigint) {
    return { error: 'Số tiền quá lớn. Vui lòng nhập mức lương thấp hơn.' };
  }
  return { value: digits };
}

export function formatHourlyMinimum(value) {
  return value === null ? '' : vnd.format(BigInt(value));
}

function searchText(value) {
  return value.toLocaleLowerCase('vi-VN').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
}

export function searchActivityCatalogue(catalogue, query) {
  const terms = searchText(query).trim().split(/\s+/);
  return catalogue.filter(item => {
    const text = searchText(`${item.name_vi} ${item.category_name_vi}`);
    return terms.every(term => text.includes(term));
  });
}
