// SPDX-License-Identifier: AGPL-3.0-or-later

import {describeAdminAuditCoverage} from '@app/api/admin/tests/audit_coverage/AdminAuditCoverage';
import {VerificationAdminAuditCases} from '@app/api/admin/tests/audit_coverage/VerificationAdminAuditCases';

describeAdminAuditCoverage('VerificationAdminController', VerificationAdminAuditCases);
