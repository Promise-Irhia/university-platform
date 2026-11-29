import { Injectable, OnModuleInit } from '@nestjs/common';
import { GovernanceService } from '../governance/governance.service';
import { AcademicAdminService } from './academic-admin.service';
import { RegistrationService } from './registration.service';

/** Tells the governance module how to carry out each approved academic request. */
@Injectable()
export class AcademicApprovals implements OnModuleInit {
  constructor(private gov: GovernanceService, private admin: AcademicAdminService, private reg: RegistrationService) {}
  onModuleInit() {
    this.gov.register('STUDENT_ACADEMIC_UPDATE', (actor, p) => this.admin.updateStudentAcademic(actor, p.studentId, p.data));
    this.gov.register('STUDENT_HISTORY_ADD', (actor, p) => this.admin.addHistory(actor, p.studentId, p.data));
    this.gov.register('CREDIT_OVERRIDE', (actor, p) => this.reg.createOverride(actor, p.dto));
  }
}
