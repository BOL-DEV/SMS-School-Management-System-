import { expect, test, type Page } from "@playwright/test";
import {
  closeSeedDb,
  ensurePlatformAdmin,
  seedAcademicResultsAndPortal,
} from "./e2e-seed.mjs";

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
const apiUrl = process.env.E2E_API_URL ?? "http://127.0.0.1:4010";

async function signInViaUi(page: Page, username: string, password: string) {
  await page.goto("/login");
  await page.locator("#username").fill(username);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Sign In" }).click();
}

async function signOutViaUi(page: Page) {
  await page.getByRole("button", { name: "Sign Out" }).first().click();
  await expect(page).toHaveURL(/\/login/);
}

test.afterAll(async () => {
  await closeSeedDb();
});

test("Slice 9 E2E: dual-theme parity and full cross-portal workflow", async ({ page }) => {
  test.skip(!databaseUrl, "TEST_DATABASE_URL or DATABASE_URL is required");

  const pageErrors: string[] = [];
  const serverErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("response", (res) => {
    if (res.status() >= 500) {
      serverErrors.push(`${res.status()} ${res.url()}`);
    }
  });

  const admin = await ensurePlatformAdmin(databaseUrl);

  // 1. Dual-Theme Parity Check on /login (Soft Ivory #FAF8F3 <-> Midnight #08090B)
  await page.goto("/login");
  const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(lightBg).toBe("rgb(250, 248, 243)");

  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(darkBg).toBe("rgb(8, 9, 11)");
  const storedTheme = await page.evaluate(() => window.localStorage.getItem("bolxolve_theme"));
  expect(storedTheme).toBe("dark");

  await page.getByRole("button", { name: "Switch to light theme" }).click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);

  // 2. Platform Operations UI: Overview -> Billing & Revenue (set rate) -> Organizations 4-Stage Guided Onboarding
  await signInViaUi(page, admin.username, admin.password);
  await expect(page).toHaveURL(/\/platform$/);
  await expect(page.getByRole("heading", { name: "Platform Overview" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Platform Configuration" }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Security & Audit" }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Platform Administrators" }).first()).toBeVisible();

  await page.getByRole("link", { name: "Billing & Revenue" }).first().click();
  await expect(page).toHaveURL(/\/platform\/billing/);
  await page.getByPlaceholder("Enter unit amount").fill("500");
  await page
    .getByPlaceholder("Pricing effective notice or justification")
    .fill("E2E Standard Term Rate");
  await page.getByRole("button", { name: "Publish Standard Rate" }).click();
  await expect(page.getByText(/₦500\.00/).first()).toBeVisible();

  await page.getByRole("link", { name: "Organizations" }).first().click();
  await expect(page).toHaveURL(/\/platform\/organizations/);
  const orgName = `E2E Zenith Academy ${admin.suffix}`;
  const orgSlug = `zenith-${admin.suffix}`;
  const ownerTempPass = "OwnerTemp#2026";
  await page.getByRole("button", { name: "Create Organization" }).click();
  await page.getByPlaceholder("Greenfield Schools Group", { exact: true }).fill(orgName);
  await page.getByPlaceholder("greenfield", { exact: true }).fill(orgSlug);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByPlaceholder("Owner Full Name").fill(`Amaka Nwosu ${admin.suffix}`);
  await page.getByPlaceholder("Password (min 8 chars)").fill(ownerTempPass);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Confirm & Create Organization" }).click();

  const noticeBanner = page.getByText(/Created .* with owner username /).first();
  await expect(noticeBanner).toBeVisible();
  const noticeText = await noticeBanner.innerText();
  const usernameMatch = noticeText.match(/with owner username ([a-z0-9._-]+)/i);
  if (!usernameMatch?.[1]) {
    throw new Error(`Expected owner username in notice text: ${noticeText}`);
  }
  const ownerUsername = usernameMatch[1];

  await expect(page.getByText(/Showing 1–/).first()).toBeVisible();
  await expect(page.getByLabel("Rows per page").first()).toBeVisible();

  await signOutViaUi(page);

  // 3. Organization Owner signs straight into /org (ACTIVE immediately), Profile & Security workspace updates details + password -> /org Branch Provisioning
  const ownerNewPass = "OwnerStrong#2026";
  await signInViaUi(page, ownerUsername, ownerTempPass);
  await expect(page).toHaveURL(/\/org/);

  await page.getByRole("link", { name: "Profile & Security" }).first().click();
  await expect(page).toHaveURL(/\/profile/);
  await expect(page.getByRole("navigation", { name: "Workspace Navigation" })).toBeVisible();
  await page.locator("#profilePhone").fill("+234 800 555 0199");
  await page.getByRole("button", { name: "Save Profile Details" }).click();
  await expect(page.getByText(/Profile details updated/i).first()).toBeVisible();

  await page.locator("#currentPassword").fill(ownerTempPass);
  await page.locator("#newPassword").fill(ownerNewPass);
  await page.locator("#confirmPassword").fill(ownerNewPass);
  await page.getByRole("button", { name: "Update Password" }).click();
  await expect(page.getByText(/Password updated/i).first()).toBeVisible();
  await page.getByRole("link", { name: "Overview" }).first().click();
  await expect(page).toHaveURL(/\/org$/);

  await page.getByRole("button", { name: "Create Branch" }).first().click();
  await expect(page).toHaveURL(/\/org\/branches\/create$/);
  await page.getByPlaceholder("e.g. Victoria Island Campus", { exact: true }).fill("Ikeja Campus");
  await page.getByPlaceholder("e.g. victoria-island-campus", { exact: true }).fill("ikeja-campus");
  await page.getByRole("button", { name: "Create Branch" }).click();
  await expect(page).toHaveURL(/\/org\/branches\/ikeja-campus$/);
  await expect(page.getByText("Ikeja Campus").first()).toBeVisible();

  await page.getByRole("link", { name: "Branches" }).first().click();
  await expect(page).toHaveURL(/\/org\/branches$/);
  await expect(page.getByText(/Showing 1–/).first()).toBeVisible();
  await expect(page.getByLabel("Rows per page").first()).toBeVisible();

  await signOutViaUi(page);

  // 4. Populate academic structure, teacher, student (triggers live term billing), v2 results & published report card
  const seeded = await seedAcademicResultsAndPortal({
    apiUrl,
    orgOwnerUsername: ownerUsername,
    orgOwnerPassword: ownerNewPass,
    suffix: admin.suffix,
  });

  // 5. Verify all Branch Admin routes render populated data cleanly
  await signInViaUi(page, seeded.branchHead.username, seeded.branchHead.password);
  await expect(page).toHaveURL(/\/branch/);
  for (const route of [
    "/branch/academics",
    "/branch/students",
    "/branch/teachers",
    "/branch/assessments",
    "/branch/results",
    "/branch/reports",
  ]) {
    await page.goto(route);
    await expect(page.locator("main")).toBeVisible();
  }
  await expect(page.getByText(/Showing 1–/).first()).toBeVisible();
  await expect(page.getByLabel("Rows per page").first()).toBeVisible();

  await page.goto("/branch/students");
  await expect(page.getByLabel("Select all students on page")).toBeVisible();
  await page.getByLabel("Select all students on page").check();
  await expect(page.getByRole("button", { name: /Bulk Reassign \(/i })).toBeVisible();
  await page.getByLabel("Select all students on page").uncheck();

  await page.goto("/branch/settings");
  const uploadSwitch = page.getByRole("switch", { name: "Result Upload Window" });
  await expect(uploadSwitch).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText("Upload Window: OPEN")).toBeVisible();

  await signOutViaUi(page);

  // 6. Verify Teacher workspace & Stitch teacher routes (Overview, My Class, My Subjects, Assignments, Promotions)
  await signInViaUi(page, seeded.teacher.username, seeded.teacher.password);
  await expect(page).toHaveURL(/\/teacher/);
  await expect(page.getByRole("heading", { name: /Mathematics/i }).first()).toBeVisible();
  await expect(page.getByText("Branch Portal")).toHaveCount(0);
  await expect(page.getByText("Teacher Portal")).toBeVisible();
  await expect(page.getByRole("link", { name: "Students", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Results", exact: true })).toHaveCount(0);
  for (const tRoute of [
    "/teacher/classes",
    "/teacher/subjects",
    "/teacher/assignments",
    "/teacher/promotions",
  ]) {
    await page.goto(tRoute);
    await expect(page.locator("main")).toBeVisible();
  }

  // Verify Class Teacher tabs are cleanly separated: Students (bio profile), Subjects (add/remove), Results (cumulative + sheets)
  await page.goto("/teacher/classes");
  await page.getByRole("button", { name: "Edit Profile" }).first().click();
  await expect(page.getByRole("button", { name: "Save Changes" })).toBeVisible();
  await expect(page.getByText("Class Result Records")).toHaveCount(0);
  await page.getByRole("button", { name: "Cancel", exact: true }).first().click();

  await page.getByRole("button", { name: /^Subjects \(/i }).click();
  await page.getByRole("button", { name: "Add Subject" }).first().click();
  await page.getByPlaceholder("e.g. Agricultural Science").fill("Civic Education");
  await page.locator("form").getByRole("button", { name: "Add Subject" }).click();
  await expect(page.getByText("Civic Education").first()).toBeVisible();
  await page.getByRole("button", { name: "Remove Civic Education" }).click();
  await expect(page.getByText(/Removed "Civic Education"/i)).toBeVisible();

  await page.getByRole("button", { name: "Results", exact: true }).click();
  await expect(page.getByText(/Student Cumulative Results/i)).toBeVisible();
  await expect(page.getByText(/Subject Results/i)).toBeVisible();
  await expect(page.getByText(/Subject Score Sheets/i)).toHaveCount(0);

  // Verify Teacher Promotions shows only when active term is promotional, with simplified action buttons
  await expect(page.getByRole("link", { name: "Promotions" }).first()).toBeVisible();
  await page.goto("/teacher/promotions");
  await expect(page.getByRole("heading", { name: "Class Promotions & Graduation" })).toBeVisible();
  await expect(page.getByText("Cumulative Avg")).toBeVisible();
  await expect(page.getByLabel("Promote all to")).toBeVisible();

  // Verify Teacher Reports shows 1 row per student with multi-term selection and Download PDF
  await page.getByRole("link", { name: "Reports" }).first().click();
  await expect(page).toHaveURL(/\/teacher\/reports$/);
  await expect(page.getByRole("heading", { name: "Class Report Cards" })).toBeVisible();
  await expect(page.getByText("Select Term(s) for Report Card")).toBeVisible();
  await expect(page.getByRole("button", { name: "Download PDF" }).first()).toBeVisible();

  // Verify Subject Teacher can edit directly while Upload Window is OPEN inside My Subjects
  await page.goto("/teacher/subjects");
  await expect(page.getByRole("button", { name: "Save Draft Scores" })).toBeVisible();
  await expect(page.getByText("Upload Window: OPEN")).toBeVisible();

  await signOutViaUi(page);

  // 7. Verify Student Portal: sidebar navigation, published 86.00% result, zero class rank/position (SO-04)
  await signInViaUi(page, seeded.student.username, seeded.student.password);
  await expect(page).toHaveURL(/\/student/);
  await expect(page.getByText(seeded.studentName).first()).toBeVisible();
  await page.getByRole("link", { name: "My Results" }).first().click();
  await expect(page.getByText(/86(\.00)?/).first()).toBeVisible();
  const portalBodyText = await page.locator("main").innerText();
  expect(portalBodyText).not.toMatch(/Class Rank|Class Position/i);

  await signOutViaUi(page);

  // 8. Org Owner dedicated routes (Academic Overview, Staff, Settings, Billing -> Issue Invoice -> Initiate Payment)
  await signInViaUi(page, ownerUsername, ownerNewPass);
  await expect(page).toHaveURL(/\/org$/);
  await expect(page.getByText("Ikeja Campus").first()).toBeVisible();

  await page.getByRole("link", { name: "Academic Overview" }).first().click();
  await expect(page).toHaveURL(/\/org\/academics$/);
  await expect(page.getByText("Ikeja Campus").first()).toBeVisible();

  await page.goto("/org/branches/ikeja-campus");
  await expect(page).toHaveURL(/\/org\/branches\/ikeja-campus$/);
  await page.getByRole("button", { name: /^Teachers \(/i }).click();
  await expect(page.getByRole("button", { name: "Create Teacher" })).toBeVisible();
  await page.getByRole("button", { name: /^Students \(/i }).click();
  await expect(page.getByRole("button", { name: "Register Student" })).toBeVisible();
  await page.getByRole("button", { name: /^Classes & Subjects \(/i }).click();
  await expect(page.getByRole("button", { name: "Create Class" })).toBeVisible();

  await page.getByRole("link", { name: "Organization Staff" }).first().click();
  await expect(page).toHaveURL(/\/org\/staff$/);
  await expect(page.getByText(/Showing 1–/).first()).toBeVisible();

  await page.getByRole("link", { name: "Organization Settings" }).first().click();
  await expect(page).toHaveURL(/\/org\/settings$/);
  await expect(page.getByText("School Logo").first()).toBeVisible();

  await page.getByRole("link", { name: "Billing" }).first().click();
  await expect(page).toHaveURL(/\/org\/billing$/);
  await expect(page.getByText(/Ikeja Campus/).first()).toBeVisible();
  await expect(page.getByText(/₦500\.00/).first()).toBeVisible();

  await page.getByRole("button", { name: "Issue Invoice Snapshot" }).click();
  await expect(page.getByText(/Issued.*INVOICE/i).first()).toBeVisible();

  await page.getByRole("button", { name: "Initiate Payment" }).click();
  await page.getByPlaceholder("Enter payment amount").fill("500");
  await page.getByRole("button", { name: "Create Payment Reference" }).click();
  await expect(page.getByText(/PENDING/i).first()).toBeVisible();
  await expect(page.getByText(/Showing 1–/).first()).toBeVisible();
  await expect(page.getByLabel("Rows per page").first()).toBeVisible();

  await signOutViaUi(page);

  // 9. Platform Organization Details Billing Settlement -> Confirm Verified + Issue Manual Credit
  await signInViaUi(page, admin.username, admin.password);
  await expect(page).toHaveURL(/\/platform$/);
  await page.getByRole("link", { name: "Billing & Revenue" }).first().click();
  await expect(page).toHaveURL(/\/platform\/billing/);
  await page
    .locator("tr", { hasText: orgName })
    .getByRole("button", { name: "Manage Billing" })
    .click();
  await expect(page).toHaveURL(/\/platform\/organizations\/zenith-[^/?]+\?tab=billing/);

  await page.getByRole("button", { name: "Confirm Verified" }).first().click();
  await page.getByPlaceholder("e.g. BANK-NIBSS-20261213-88412").fill(`BANK-E2E-${admin.suffix}`);
  await page.getByRole("button", { name: "Confirm & Issue Receipt" }).click();
  await expect(page.getByText(/PAID/i).first()).toBeVisible();

  await page.getByRole("button", { name: "Issue Manual Credit" }).click();
  await page.getByPlaceholder("Enter credit amount").fill("100");
  await page
    .getByPlaceholder("e.g. Verified withdrawal prior to mid-term exams")
    .fill("E2E Verified Credit Adjustment");
  await page.getByRole("button", { name: "Issue Billing Credit" }).click();
  await expect(page.getByText(/₦100\.00/).first()).toBeVisible();

  // 10. Verify 7 Org Sections, Nested 10-Section Branch Detail, Global Search & Platform Control Sections
  await page.getByRole("button", { name: /People & Access/i }).click();
  await expect(page.getByText(seeded.studentName).first()).toBeVisible();

  await page.getByRole("button", { name: /Billing \(/i }).click();
  await expect(page.getByLabel("Agreement Mode")).toHaveCount(0);
  await page.getByPlaceholder("Enter custom unit rate").fill("450");
  await page.getByRole("button", { name: "Save Private Pricing Rate" }).click();
  await expect(page.getByText(/₦450\.00/).first()).toBeVisible();

  await page.getByRole("button", { name: /^Domains \(/i }).click();
  await expect(page.getByText(/Default Platform Subdomain/i).first()).toBeVisible();
  await page.getByRole("button", { name: "Register Domain / Subdomain" }).click();
  await expect(page.getByText(/Target Scope/i)).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: /^Organization Activity \(/i }).click();
  await expect(page.getByText(/First Term/i).first()).toBeVisible();

  // Verify Organization Settings includes School Logo + Contact Details
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByText("School Logo")).toBeVisible();
  await page.getByPlaceholder("e.g. Lagos", { exact: true }).fill("Abuja");
  await page.getByRole("button", { name: "Save Organization Settings" }).click();
  await expect(page.getByText(/Organization settings updated/i).first()).toBeVisible();

  await page.getByRole("button", { name: /^Branches \(/i }).click();
  await page.getByRole("button", { name: "View Branch" }).first().click();
  await expect(page).toHaveURL(/\/platform\/organizations\/zenith-[^/]+\/branches\/ikeja-campus/);
  await expect(page.getByRole("button", { name: /^Classes \(/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /Classes & Subjects/i })).toHaveCount(0);

  // Create Class via Branch Detail UI
  await page.getByRole("button", { name: /^Classes \(/i }).click();
  await page.getByRole("button", { name: "Create Class" }).click();
  await page.getByPlaceholder("e.g. SS 1 Science or JSS 2").fill("SS 1");
  await page.locator("form").getByRole("button", { name: "Create Class" }).click();
  await expect(page.getByText("SS 1").first()).toBeVisible();

  // Create Branch Administrator via Branch Detail UI with inline role & permissions, then edit permissions
  await page.getByRole("button", { name: /^Branch Administrators \(/i }).click();
  await page.getByRole("button", { name: "Create Administrator" }).click();
  await page.getByPlaceholder("Administrator Full Name").fill(`E2E Branch Admin ${admin.suffix}`);
  await page.getByPlaceholder("e.g. Branch Head, Exam Officer").fill("Exam Operations Officer");
  await page.getByRole("button", { name: "Exam Officer" }).click();
  await page.getByRole("button", { name: "Admissions Registrar" }).click();
  await expect(page.getByRole("button", { name: "Exam Officer" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("button", { name: "Admissions Registrar" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByPlaceholder("Password (min 8 chars)").fill("BranchAdmin#2026");
  await page.locator("form").getByRole("button", { name: "Create Administrator" }).click();
  await expect(page.getByText(`E2E Branch Admin ${admin.suffix}`).first()).toBeVisible();
  await expect(page.getByText("Exam Operations Officer").first()).toBeVisible();

  const branchAdminRow = page.locator("tr", { hasText: `E2E Branch Admin ${admin.suffix}` });
  await branchAdminRow.getByRole("button", { name: "Edit" }).click();
  await page.locator("form input[type='text']").nth(1).fill("Senior Exam Officer");
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expect(page.getByText("Senior Exam Officer").first()).toBeVisible();

  // Verify header Add Subject does not pre-select JSS 1 and clicking outside closes modal
  await page.getByRole("button", { name: /^Classes \(/i }).click();
  await page.getByRole("button", { name: "Add Subject", exact: true }).click();
  await expect(
    page.locator("form label", { hasText: "JSS 1" }).locator('input[type="checkbox"]'),
  ).not.toBeChecked();
  await page.locator('[role="dialog"]').click({ position: { x: 8, y: 8 } });
  await expect(page.getByRole("heading", { name: "Add Subject to Class" })).toHaveCount(0);

  // Create Subject directly under SS 1 from the Classes Tab, plus add & remove Physics inline
  await expect(page.getByRole("button", { name: /^Subjects \(/i })).toHaveCount(0);
  const ss1Row = page.locator("tr").filter({ has: page.locator("td:first-child", { hasText: /^SS 1$/ }) });
  await ss1Row.getByRole("button", { name: /\+ Add Subject/i }).click();
  await expect(page.getByPlaceholder("e.g. BIO")).toHaveCount(0);
  await page.getByPlaceholder("e.g. Further Mathematics").fill("Biology");
  await page.locator("form").getByRole("button", { name: "Add Subject" }).click();
  await expect(ss1Row.getByText(/Biology/i).first()).toBeVisible();

  await ss1Row.getByRole("button", { name: /\+ Add Subject/i }).click();
  await page.getByPlaceholder("e.g. Further Mathematics").fill("Physics");
  await page.locator("form").getByRole("button", { name: "Add Subject" }).click();
  await expect(ss1Row.getByText(/Physics/i).first()).toBeVisible();
  await ss1Row.getByRole("button", { name: "Remove Physics from SS 1" }).click();
  await expect(ss1Row.getByText(/Physics/i)).toHaveCount(0);

  // Create Teacher via Branch Detail UI (no Teaching Responsibility selector) -> Assign Class & Assign Subject
  await page.getByRole("button", { name: /^Teachers \(/i }).click();
  await page.getByRole("button", { name: "Create Teacher" }).click();
  await expect(page.getByText("Teaching Responsibility")).toHaveCount(0);
  await page.getByPlaceholder("Teacher Full Name").fill(`E2E Extra Teacher ${admin.suffix}`);
  await page.getByPlaceholder("Teacher Password").fill("ExtraTeacher#2026");
  await page.locator("form").getByRole("button", { name: "Create Teacher" }).click();
  await expect(page.getByText(`E2E Extra Teacher ${admin.suffix}`).first()).toBeVisible();

  const teacherRow = page.locator("tr", { hasText: `E2E Extra Teacher ${admin.suffix}` });
  await expect(teacherRow.getByText("ACTIVE").first()).toBeVisible();
  await teacherRow.getByRole("button", { name: "Assign Class" }).click();
  await page.locator("form select").nth(1).selectOption({ label: "SS 1" });
  await page.getByRole("button", { name: "Confirm Class Assignment" }).click();
  await expect(teacherRow.getByText(/SS 1/).first()).toBeVisible();

  await teacherRow.getByRole("button", { name: "Assign Subject" }).click();
  await page.locator("form select").nth(1).selectOption({ label: "SS 1" });
  const bioOptionValue = await page
    .locator("form select")
    .nth(2)
    .locator("option", { hasText: /Biology/i })
    .first()
    .getAttribute("value");
  if (!bioOptionValue) throw new Error("Biology option missing in Assign Subject modal");
  await page.locator("form select").nth(2).selectOption(bioOptionValue);
  await page.getByRole("button", { name: "Confirm Subject Assignment" }).click();
  await expect(teacherRow.getByText(/BIO/i).first()).toBeVisible();

  const chidiRow = page.locator("tr", { hasText: "Chidi Nwosu" });
  await chidiRow.getByRole("button", { name: "Assign Class" }).click();
  await page.locator("form select").nth(1).selectOption({ label: "SS 1" });
  await page.getByRole("button", { name: "Confirm Class Assignment" }).click();
  await expect(
    page
      .getByRole("region", { name: "Notifications" })
      .getByText(/SS 1 already has an active Class Teacher/i)
      .first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  // Register Student via Branch Detail UI
  await page.getByRole("button", { name: /^Students \(/i }).click();
  await expect(page.getByText(/Zainab/i).first()).toBeVisible();
  await page.getByRole("button", { name: "Register Student" }).click();
  await page.getByPlaceholder("ADM-2026-001").fill(`ADM-E2E-${admin.suffix.slice(0, 4)}`);
  await page.getByLabel("Gender").selectOption("Female");
  await page.getByPlaceholder("First Name").fill("Ngozi");
  await page.getByPlaceholder("Last Name").fill("Eze");
  await page.locator("form").getByRole("button", { name: "Register Student" }).click();
  await expect(page.getByText(/Eze Ngozi/i).first()).toBeVisible();

  // Edit Academic Session & Term dates (elongate/shorten period)
  await page.getByRole("button", { name: "Academic Sessions & Terms" }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).first().click();
  await page.locator('form input[type="date"]').nth(1).fill("2027-08-15");
  await page.getByRole("button", { name: "Save Session" }).click();
  await expect(page.getByText(/2027-08-15/).first()).toBeVisible();

  await page.getByRole("button", { name: "Edit", exact: true }).nth(1).click();
  await page.locator('form input[type="date"]').nth(1).fill("2026-12-22");
  await page.getByRole("button", { name: "Save Term" }).click();
  await expect(page.getByText(/2026-12-22/).first()).toBeVisible();

  // Create a draft Academic Session and verify deleting it cleanly
  await page.getByRole("button", { name: "Create Session" }).click();
  await page.getByPlaceholder("e.g. 2026/2027 Session").fill("2028/2029 E2E");
  await page.locator('form input[type="date"]').first().fill("2028-09-01");
  await page.locator('form input[type="date"]').nth(1).fill("2029-07-31");
  await page.locator("form").getByRole("button", { name: "Create Session" }).click();
  await expect(page.getByRole("heading", { name: "2028/2029 E2E" })).toBeVisible();
  await page
    .locator("div.space-y-3")
    .filter({ has: page.getByRole("heading", { name: "2028/2029 E2E" }) })
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await page.getByRole("button", { name: "Delete Session" }).click();
  await expect(page.getByRole("heading", { name: "2028/2029 E2E" })).toHaveCount(0);

  // Deleted academic session is logged in Branch Activity AND Organization Activity
  await page.getByRole("button", { name: "Branch Activity" }).click();
  await expect(page.getByText(/ACADEMIC_SESSION_DELETED/).first()).toBeVisible();
  await expect(page.getByText(/2028\/2029 E2E/).first()).toBeVisible();

  await page.getByRole("button", { name: new RegExp(`Back to ${orgName}`) }).click();
  await page.getByRole("button", { name: /^Organization Activity \(/i }).click();
  await expect(page.getByText(/ACADEMIC_SESSION_DELETED/).first()).toBeVisible();
  await expect(page.getByText(/2028\/2029 E2E/).first()).toBeVisible();

  await page.getByRole("button", { name: /^Branches \(/i }).click();
  await page.getByRole("button", { name: "View Branch" }).first().click();

  // Confirm Student Portal Access Controls checkboxes are removed from Branch Settings
  await page.getByRole("button", { name: "Branch Settings" }).click();
  await expect(page.getByText("Student Portal Access Controls")).toHaveCount(0);
  await page.getByRole("button", { name: "Branch Overview" }).click();

  await expect(page.getByRole("button", { name: "Result Management Overview" })).toBeVisible();
  await page.getByRole("button", { name: "Result Management Overview" }).click();
  await expect(
    page.getByText(/Individual student scores are kept private to authorized branch educators/i),
  ).toBeVisible();

  await page.getByRole("link", { name: "Platform Configuration" }).first().click();
  await expect(page).toHaveURL(/\/platform\/config/);
  await expect(page.getByRole("heading", { name: "Platform Configuration" })).toBeVisible();

  await page.getByRole("link", { name: "Security & Audit" }).first().click();
  await expect(page).toHaveURL(/\/platform\/audit/);
  await expect(
    page
      .locator("tbody")
      .getByText(/ORG_CREATED|PRICING_AGREEMENT_SET|PAYMENT_CONFIRMED|CREDIT_ISSUED/i)
      .first(),
  ).toBeVisible();

  await page.getByRole("link", { name: "Platform Administrators" }).first().click();
  await expect(page).toHaveURL(/\/platform\/admins/);
  await expect(page.getByText(admin.username).first()).toBeVisible();
  await expect(page.getByText("New Platform Role")).toHaveCount(0);
  await expect(page.getByText(/Platform Roles \(/)).toHaveCount(0);
  await page.getByRole("button", { name: "Add Platform Admin" }).click();
  await page.getByPlaceholder("e.g. Tunde Bakare").fill(`E2E Limited Admin ${admin.suffix}`);
  await page.getByPlaceholder("e.g. Billing Operations Officer").fill("Audit & Org Viewer");
  await page.getByPlaceholder("Min 8 characters").fill("PlatLimited#2026");
  await page.getByRole("button", { name: "Organization Manager" }).click();
  await page.getByRole("button", { name: "Billing Operations" }).click();
  await expect(page.getByRole("button", { name: "Organization Manager" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("button", { name: "Billing Operations" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByText("Permissions (5 of 9 selected)")).toBeVisible();
  await page.locator("form").getByRole("button", { name: "Create Platform Admin" }).click();
  await expect(page.getByText(`E2E Limited Admin ${admin.suffix}`).first()).toBeVisible();

  const globalSearch = page.getByLabel("Global platform search");
  await globalSearch.fill("Zainab");
  await expect(page.getByText(/Ikeja Campus/i).first()).toBeVisible();

  expect(pageErrors).toEqual([]);
  expect(serverErrors).toEqual([]);
});

test("AppShell renders loading skeleton instead of cross-role nav flash while auth loads", async ({
  page,
}) => {
  let releaseAuthMe!: () => void;
  const authMeGate = new Promise<void>((resolve) => {
    releaseAuthMe = resolve;
  });

  await page.route("**/api/v1/auth/me", async (route) => {
    await authMeGate;
    await route.continue();
  });

  await page.goto("/branch", { waitUntil: "domcontentloaded" });

  await expect(page.getByRole("status", { name: "Loading navigation" })).toBeVisible();
  await expect(page.getByText("Branch Portal")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Teacher Workspace" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Organization Console" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Sign In" })).toHaveCount(0);

  releaseAuthMe();
  await expect(page).toHaveURL(/\/login/);
  await page.unroute("**/api/v1/auth/me");
});
