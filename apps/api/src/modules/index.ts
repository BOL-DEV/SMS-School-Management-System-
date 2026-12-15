import type { PlatformModuleDefinition } from "./_shared/create-stub-module.js";
import { academicsModule } from "./academics/index.js";
import { accessControlModule } from "./access-control/index.js";
import { accountsModule } from "./accounts/index.js";
import { assessmentsModule } from "./assessments/index.js";
import { authModule } from "./auth/index.js";
import { branchesModule } from "./branches/index.js";
import { notificationsModule } from "./notifications/index.js";
import { organizationsModule } from "./organizations/index.js";
import { platformModule } from "./platform/index.js";
import { portalModule } from "./portal/index.js";
import { reportsModule } from "./reports/index.js";
import { resultsModule } from "./results/index.js";
import { saasModule } from "./saas/index.js";
import { studentsModule } from "./students/index.js";
import { teachersModule } from "./teachers/index.js";

export function createModuleRegistry(): PlatformModuleDefinition[] {
  return [
    authModule,
    accountsModule,
    organizationsModule,
    branchesModule,
    accessControlModule,
    academicsModule,
    studentsModule,
    teachersModule,
    assessmentsModule,
    resultsModule,
    reportsModule,
    portalModule,
    notificationsModule,
    platformModule,
    saasModule,
  ];
}
