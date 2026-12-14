import { shiftDays, todayInVietnam } from '../domain/calendar.js';

// Activity names and codes follow CATALOGUE.csv. Venue names and people are fictional.
export const activities = {
  restaurant_service: 'Phục vụ nhà hàng',
  barista: 'Pha chế',
  event_service: 'Phục vụ tiệc',
  sales: 'Bán hàng',
  home_cleaning: 'Dọn dẹp nhà cửa',
  kitchen_help: 'Phụ bếp',
};

const profile = {
  name: 'Nguyễn Minh Anh',
  city: 'Nha Trang',
  area: 'Lộc Thọ',
  photo: 'minh-anh.webp',
  radius: 5,
  workingRating: 4.9,
  hiringRating: 4.8,
  bio: 'Mình có kinh nghiệm phục vụ quán cà phê và hỗ trợ các sự kiện cuối tuần.',
  rates: [
    { activity: 'restaurant_service', minimum: 30000, icon: 'utensils' },
    { activity: 'home_cleaning', minimum: 40000, icon: 'sparkles' },
    { activity: 'kitchen_help', minimum: null, icon: 'chef' },
  ],
};

const workers = [
  { name: 'Trần Văn Nam', photo: 'van-nam.webp', rating: 4.9, reviews: 16, distance: 1.2, favorite: true, skills: ['restaurant_service', 'barista'] },
  { name: 'Lê Thị Hoa', photo: 'thi-hoa.webp', rating: 4.8, reviews: 25, distance: 0.8, favorite: true, skills: ['restaurant_service', 'event_service', 'sales'] },
  { name: 'Phạm Tuấn', photo: 'pham-tuan.webp', rating: null, reviews: 0, distance: 1.5, favorite: false, skills: ['restaurant_service', 'barista', 'event_service', 'kitchen_help'] },
];

const evening = { start: '18:00', end: '22:00' };
const morning = { start: '08:00', end: '12:00' };
const weekly = [[evening], [evening], [], [evening], [], [morning, evening], []];

export function getDemoData(now = new Date()) {
  const today = todayInVietnam(now);
  const date = offset => shiftDays(today, offset);
  return {
    today,
    profile,
    workers,
    weekly,
    available: [{ day: date(1), ...evening }, { day: date(3), start: '14:00', end: '17:00' }],
    invitations: [
      {
        id: 'invite-restaurant', title: activities.restaurant_service, host: 'Nhà hàng Biển Xanh', area: 'Nha Trang',
        distance: 1.2, rating: 4.8, photo: 'restaurant.webp', day: today, ...evening, pay: 140000, rate: 35000,
        notes: 'Áo sơ mi trắng · Có cơm tối',
      },
      {
        id: 'invite-event', title: activities.event_service, host: 'Tiệc bên biển', area: 'Vĩnh Hải, Nha Trang',
        distance: 2.4, rating: 4.7, photo: 'event.webp', day: date(2), start: '17:00', end: '21:00', pay: 180000, rate: 45000,
        notes: 'Hỗ trợ chuẩn bị bàn tiệc và đón khách.',
      },
    ],
    accepted: [
      {
        id: 'job-coffee', title: 'Phục vụ quán cà phê', host: 'Cà phê Góc Biển', area: 'Nguyễn Thiện Thuật, Nha Trang',
        photo: 'coffee.webp', day: date(1), ...morning, pay: 140000, rate: 35000,
        notes: 'Hỗ trợ phục vụ tại bàn và chuẩn bị khu vực khách ngồi.',
      },
      {
        id: 'job-event', title: activities.event_service, host: 'Nhà hàng Biển Xanh', area: 'Trần Phú, Nha Trang',
        photo: 'event.webp', day: date(4), start: '17:00', end: '21:00', pay: 180000, rate: 45000,
        notes: 'Có mặt trước giờ làm 10 phút để nhận khu vực phục vụ.',
      },
      {
        id: 'job-barista', title: activities.barista, host: 'Cà phê Góc Biển', area: 'Nguyễn Thiện Thuật, Nha Trang',
        photo: 'coffee.webp', day: date(6), ...morning, pay: 160000, rate: 40000,
        notes: 'Chuẩn bị đồ uống theo thực đơn của quán.',
      },
    ],
    posted: [
      {
        id: 'post-restaurant', title: activities.restaurant_service, host: 'Bữa tối cuối tuần', area: 'Lộc Thọ, Nha Trang',
        photo: 'restaurant.webp', day: date(5), ...evening, pay: 140000, rate: 35000, needed: 2, confirmed: [workers[0]],
        notes: 'Phục vụ tại bàn trong buổi tối.',
      },
      {
        id: 'post-event', title: activities.event_service, host: 'Tiệc gặp mặt', area: 'Vĩnh Hải, Nha Trang',
        photo: 'event.webp', day: date(7), start: '17:00', end: '21:00', pay: 180000, rate: 45000, needed: 3, confirmed: workers,
        notes: 'Chuẩn bị khu vực đón khách và phục vụ đồ uống.',
      },
    ],
    completed: [
      { id: 'history-cafe', title: 'Phục vụ quán cà phê', host: 'Cà phê Góc Biển', day: date(-2), pay: 210000 },
      { id: 'history-event', title: activities.event_service, host: 'Tiệc bên biển', day: date(-5), pay: 350000 },
      { id: 'history-food', title: activities.restaurant_service, host: 'Nhà hàng Biển Xanh', day: date(-8), pay: 490000 },
      { id: 'history-coffee', title: activities.barista, host: 'Cà phê Góc Biển', day: date(-12), pay: 700000 },
    ],
  };
}
