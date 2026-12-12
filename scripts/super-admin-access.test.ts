import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  isPlatformAdminRole,
  PLATFORM_PERMISSIONS,
  PLATFORM_ROLES,
  resolveEffectivePlatformPermissions,
} from '../src/shared/capabilities.ts';

const BASE_URL = 'http://127.0.0.1:3000';
const ROOT_DIR = process.cwd();

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
}

function collectFilesRecursive(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(full));
    } else if (/\.(ts|tsx|html)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

test('Static UI audit: zero visible Super Admin entry points outside direct /super-admin route', () => {
  const appTsx = readWorkspaceFile('src/App.tsx');
  assert.match(appTsx, /pathname === '\/super-admin' \|\| pathname\.startsWith\('\/super-admin\/'\)/);
  assert.match(appTsx, /<SuperAdminConsole \/>/);

  const deletedTabPath = path.join(ROOT_DIR, 'src/components/dashboard/TenantControlsTab.tsx');
  assert.equal(fs.existsSync(deletedTabPath), false, 'TenantControlsTab.tsx must not exist');

  const componentFiles = [
    ...collectFilesRecursive(path.join(ROOT_DIR, 'src/components')),
    path.join(ROOT_DIR, 'index.html'),
  ];

  for (const filePath of componentFiles) {
    const rel = path.relative(ROOT_DIR, filePath).split(path.sep).join('/');
    const content = fs.readFileSync(filePath, 'utf8');
    assert.equal(
      content.includes('/super-admin'),
      false,
      `Found forbidden /super-admin link or reference in ${rel}`,
    );
    assert.equal(
      content.includes('TenantControlsTab'),
      false,
      `Found forbidden TenantControlsTab reference in ${rel}`,
    );
  }
});

test('Role capability matrix: organization and session roles never receive platform admin access', () => {
  const nonAdminRoles = [
    PLATFORM_ROLES.ORGANIZATION_OWNER,
    PLATFORM_ROLES.ORGANIZATION_ADMIN,
    PLATFORM_ROLES.ORGANIZATION_MANAGER,
    PLATFORM_ROLES.INSTRUCTOR,
    PLATFORM_ROLES.ASSISTANT,
    PLATFORM_ROLES.PARTICIPANT,
    PLATFORM_ROLES.GUEST,
  ];

  for (const role of nonAdminRoles) {
    assert.equal(isPlatformAdminRole(role, false), false, `${role} must not be a platform admin role`);
    assert.deepEqual(
      resolveEffectivePlatformPermissions(role, [PLATFORM_PERMISSIONS.ANALYTICS_VIEW, PLATFORM_PERMISSIONS.MEETINGS_MANAGE], false),
      [],
      `${role} must resolve zero platform permissions even with explicit permission list`,
    );
  }

  for (const adminRole of [PLATFORM_ROLES.SUPER_ADMIN, PLATFORM_ROLES.PLATFORM_ADMIN, PLATFORM_ROLES.SUPPORT_ADMIN]) {
    assert.equal(isPlatformAdminRole(adminRole, false), true, `${adminRole} must be recognized as platform admin role`);
  }
  assert.equal(isPlatformAdminRole(PLATFORM_ROLES.PARTICIPANT, true), true);
});

test('HTTP authorization, direct URL access, org admin isolation, privilege revocation, and session logout', async () => {
  const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  // 1. Direct URL route /super-admin returns SPA HTML (no redirect away, no server 404)
  const routeResp = await fetch(`${BASE_URL}/super-admin`);
  assert.equal(routeResp.status, 200);
  const routeHtml = await routeResp.text();
  assert.match(routeHtml, /<div id="root">/);

  // 2. Unauthenticated requests to admin APIs (including unknown /api/admin paths) return 401
  for (const adminPath of [
    '/api/admin/overview',
    '/api/admin/users',
    '/api/admin/organizations',
    '/api/admin/events',
    '/api/admin/settings',
    '/api/admin/unknown-probe',
  ]) {
    const res = await fetch(`${BASE_URL}${adminPath}`);
    assert.equal(res.status, 401, `Unauthenticated ${adminPath} must return 401`);
  }

  // 3. Guest session is blocked with 403
  const guestResp = await fetch(`${BASE_URL}/api/auth/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName: 'Test Guest' }),
  });
  assert.equal(guestResp.status, 201);
  const guestData = (await guestResp.json()) as { sessionToken: string };
  const guestAdminRes = await fetch(`${BASE_URL}/api/admin/overview`, {
    headers: { Authorization: `Bearer ${guestData.sessionToken}` },
  });
  assert.equal(guestAdminRes.status, 403);

  // 4. Normal authenticated user (PARTICIPANT) & Organization Owner/Admin are blocked (403)
  const normalUserPayload = {
    username: `orguser_${unique}`,
    password: `OrgUserPass!${unique}`,
    confirmPassword: `OrgUserPass!${unique}`,
    displayName: 'Org Owner User',
    email: `org_${unique}@example.com`,
  };
  const regResp = await fetch(`${BASE_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(normalUserPayload),
  });
  assert.equal(regResp.status, 201);
  const regData = (await regResp.json()) as {
    sessionToken: string;
    user: Record<string, unknown>;
  };
  assert.equal('adminNotes' in regData.user, false, 'Register response must not expose adminNotes');
  assert.equal(regData.user.isSuperAdmin, false);
  assert.deepEqual(regData.user.platformPermissions, []);

  // Create an organization so this user becomes an Organization Owner/Admin
  const orgCreateResp = await fetch(`${BASE_URL}/api/orgs`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${regData.sessionToken}`,
    },
    body: JSON.stringify({ name: `Test Org ${unique}`, workspaceType: 'education' }),
  });
  assert.equal(orgCreateResp.status, 201);

  const meNormalResp = await fetch(`${BASE_URL}/api/auth/me`, {
    headers: { Authorization: `Bearer ${regData.sessionToken}` },
  });
  assert.equal(meNormalResp.status, 200);
  const meNormal = (await meNormalResp.json()) as {
    authenticated: boolean;
    user: Record<string, unknown>;
    organizations: Array<{ roleKey: string }>;
  };
  assert.equal(meNormal.authenticated, true);
  assert.equal('adminNotes' in meNormal.user, false, '/api/auth/me must not expose adminNotes');
  assert.equal(meNormal.organizations.length, 1);
  assert.equal(meNormal.organizations[0].roleKey, 'org_owner');

  const legacyMeResp = await fetch(`${BASE_URL}/api/me`, {
    headers: { Authorization: `Bearer ${regData.sessionToken}` },
  });
  assert.equal(legacyMeResp.status, 200);
  const legacyMe = (await legacyMeResp.json()) as { user: Record<string, unknown> };
  assert.equal('adminNotes' in legacyMe.user, false, '/api/me must not expose adminNotes');

  for (const adminPath of [
    '/api/admin/overview',
    '/api/admin/users',
    '/api/admin/organizations',
    '/api/admin/events',
    '/api/admin/settings',
    '/api/admin/security',
  ]) {
    const r = await fetch(`${BASE_URL}${adminPath}`, {
      headers: { Authorization: `Bearer ${regData.sessionToken}` },
    });
    assert.equal(r.status, 403, `Org owner must be denied ${adminPath} with 403`);
  }

  // 5. Bootstrap Super Admin (if needed) or login, verify session cookie + reload, admin APIs, and announcement isolation
  const statusResp = await fetch(`${BASE_URL}/api/auth/bootstrap-status`);
  assert.equal(statusResp.status, 200);
  const statusData = (await statusResp.json()) as { needsBootstrap: boolean };

  let superAdminToken = '';
  let superAdminCookie = '';
  if (statusData.needsBootstrap) {
    const saUsername = `superadmin_${unique}`;
    const saPassword = `SuperAdminPass!${unique}`;
    const bootResp = await fetch(`${BASE_URL}/api/auth/bootstrap-super-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: saUsername,
        password: saPassword,
        confirmPassword: saPassword,
        displayName: 'Test Super Admin',
        email: `sa_${unique}@example.com`,
      }),
    });
    assert.equal(bootResp.status, 201);

    // Explicitly log in via /api/auth/login to verify credential authentication and session cookie
    const loginResp = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: saUsername,
        password: saPassword,
        rememberMe: true,
      }),
    });
    assert.equal(loginResp.status, 200);
    const setCookie = loginResp.headers.get('set-cookie') || '';
    const cookieMatch = setCookie.match(/vorn_session=[^;]+/);
    assert.ok(cookieMatch, 'Login must set HttpOnly session cookie');
    assert.match(setCookie, /HttpOnly/i);
    superAdminCookie = cookieMatch[0];
    const loginData = (await loginResp.json()) as { sessionToken: string; user: Record<string, unknown> };
    superAdminToken = loginData.sessionToken;
    assert.equal(loginData.user.isSuperAdmin, true);
    assert.equal(loginData.user.platformRole, PLATFORM_ROLES.SUPER_ADMIN);
  }

  if (superAdminToken) {
    // Simulating page refresh using cookie only
    const refreshResp = await fetch(`${BASE_URL}/api/auth/me`, {
      headers: { Cookie: superAdminCookie },
    });
    assert.equal(refreshResp.status, 200);
    const refreshData = (await refreshResp.json()) as {
      authenticated: boolean;
      user: { isSuperAdmin: boolean; platformRole: string };
    };
    assert.equal(refreshData.authenticated, true);
    assert.equal(refreshData.user.isSuperAdmin, true);

    // Super Admin can access protected console APIs
    for (const adminPath of ['/api/admin/overview', '/api/admin/users', '/api/admin/organizations', '/api/admin/settings']) {
      const r = await fetch(`${BASE_URL}${adminPath}`, {
        headers: { Cookie: superAdminCookie },
      });
      assert.equal(r.status, 200, `Super Admin must access ${adminPath}`);
    }

    // Create admin-only announcement & verify ordinary org owner does NOT receive it
    const annResp = await fetch(`${BASE_URL}/api/admin/announcements`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`,
      },
      body: JSON.stringify({
        titleFa: `اعلان داخلی مدیران ${unique}`,
        titleEn: `Internal Admin Notice ${unique}`,
        bodyFa: 'فقط مدیران پلتفرم',
        bodyEn: 'Platform admins only',
        audience: 'admins',
        status: 'published',
      }),
    });
    assert.equal(annResp.status, 201);
    const createdAnn = (await annResp.json()) as { announcement: { id: string } };

    const adminAnnList = await fetch(`${BASE_URL}/api/announcements/active`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
    });
    assert.equal(adminAnnList.status, 200);
    const adminAnns = (await adminAnnList.json()) as { announcements: Array<{ id: string }> };
    assert.ok(adminAnns.announcements.some((a) => a.id === createdAnn.announcement.id));

    const orgOwnerAnnList = await fetch(`${BASE_URL}/api/announcements/active`, {
      headers: { Authorization: `Bearer ${regData.sessionToken}` },
    });
    assert.equal(orgOwnerAnnList.status, 200);
    const orgOwnerAnns = (await orgOwnerAnnList.json()) as { announcements: Array<{ id: string }> };
    assert.equal(
      orgOwnerAnns.announcements.some((a) => a.id === createdAnn.announcement.id),
      false,
      'Org owner must not receive admins-audience announcements',
    );

    // Privilege grant & revocation check on an active session
    const secondUserResp = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: `delegated_${unique}`,
        password: `DelegatedPass!${unique}`,
        confirmPassword: `DelegatedPass!${unique}`,
        displayName: 'Delegated Admin Test',
      }),
    });
    assert.equal(secondUserResp.status, 201);
    const secondUser = (await secondUserResp.json()) as {
      sessionToken: string;
      user: { id: number };
    };

    const promoteResp = await fetch(`${BASE_URL}/api/admin/users/${secondUser.user.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`,
      },
      body: JSON.stringify({ platformRole: PLATFORM_ROLES.PLATFORM_ADMIN }),
    });
    assert.equal(promoteResp.status, 200);

    const promotedOverview = await fetch(`${BASE_URL}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${secondUser.sessionToken}` },
    });
    assert.equal(promotedOverview.status, 200);

    // Revoke admin privileges -> existing active session must immediately get 403
    const revokeResp = await fetch(`${BASE_URL}/api/admin/users/${secondUser.user.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superAdminToken}`,
      },
      body: JSON.stringify({ platformRole: PLATFORM_ROLES.PARTICIPANT }),
    });
    assert.equal(revokeResp.status, 200);

    const revokedOverview = await fetch(`${BASE_URL}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${secondUser.sessionToken}` },
    });
    assert.equal(revokedOverview.status, 403, 'Revoked admin existing session must immediately lose access');

    // Logout immediately invalidates Super Admin session cookie/token
    const logoutResp = await fetch(`${BASE_URL}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${superAdminToken}` },
    });
    assert.equal(logoutResp.status, 200);

    const afterLogoutAdmin = await fetch(`${BASE_URL}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
    });
    assert.equal(afterLogoutAdmin.status, 401, 'Logged-out session must return 401 on /api/admin/overview');

    const afterLogoutMe = await fetch(`${BASE_URL}/api/auth/me`, {
      headers: { Authorization: `Bearer ${superAdminToken}` },
    });
    const afterLogoutMeJson = (await afterLogoutMe.json()) as { authenticated: boolean };
    assert.equal(afterLogoutMeJson.authenticated, false);
  }
});
