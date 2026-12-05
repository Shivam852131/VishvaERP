import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.BASE_URL || 'http://127.0.0.1:5055';
const ADMIN_EMAIL = __ENV.ADMIN_EMAIL || 'admin@techu.edu';
const ADMIN_PASSWORD = __ENV.ADMIN_PASSWORD || 'Admin@123';
const STUDENT_EMAIL = __ENV.STUDENT_EMAIL || 'student@techu.edu';
const STUDENT_PASSWORD = __ENV.STUDENT_PASSWORD || 'Student@123';

export const options = {
  scenarios: {
    steady_read_write_mix: {
      executor: 'ramping-vus',
      startVUs: 2,
      stages: [
        { duration: '5s', target: 15 },
        { duration: '10s', target: 25 },
        { duration: '5s', target: 0 },
      ],
      gracefulRampDown: '2s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<500'],
  },
};

export function setup() {
  const stuRes = http.post(
    `${BASE}/api/auth/login`,
    JSON.stringify({ email: STUDENT_EMAIL, password: STUDENT_PASSWORD }),
    { headers: { 'Content-Type': 'application/json', 'X-Client-Dialect': 'android' } }
  );
  const admRes = http.post(
    `${BASE}/api/auth/login`,
    JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    { headers: { 'Content-Type': 'application/json', 'X-Client-Dialect': 'website' } }
  );
  return {
    studentToken: stuRes.json('token'),
    adminToken: admRes.json('token'),
  };
}

export default function (data) {
  const hRes = http.get(`${BASE}/api/health`);
  check(hRes, { 'health 200': (r) => r.status === 200 });

  const sHeaders = { Authorization: `Bearer ${data.studentToken}`, 'X-Client-Dialect': 'android' };
  const fRes = http.get(`${BASE}/api/fees/me`, { headers: sHeaders });
  check(fRes, { 'fees/me 200': (r) => r.status === 200 });

  const cRes = http.get(`${BASE}/api/courses`, { headers: sHeaders });
  check(cRes, { 'courses 200': (r) => r.status === 200 });

  const skRes = http.get(`${BASE}/api/skills/catalog`, { headers: sHeaders });
  check(skRes, { 'skills catalog 200': (r) => r.status === 200 });

  if (data.adminToken) {
    const aRes = http.get(`${BASE}/api/dashboard/admin`, {
      headers: { Authorization: `Bearer ${data.adminToken}`, 'X-Client-Dialect': 'website' },
    });
    check(aRes, { 'admin dashboard 200': (r) => r.status === 200 });
  }

  sleep(0.1);
}
