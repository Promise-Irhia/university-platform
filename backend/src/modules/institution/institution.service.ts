import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthUser } from '../../common/auth-user';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  CreateDepartmentDto, CreateFacultyDto, CreateProgrammeDto,
  UpdateDepartmentDto, UpdateFacultyDto, UpdateProgrammeDto,
} from './dto/institution.dto';

type Tx = Prisma.TransactionClient;

@Injectable()
export class InstitutionService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private async run(actor: AuthUser, action: string, entityType: string, fn: (tx: Tx) => Promise<{ before?: any; after: { id: string } }>) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const { before, after } = await fn(tx);
        await this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action, entityType, entityId: after.id, before, after }, tx);
        return after;
      }, { timeout: 15000 });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('A record with the same code already exists');
      }
      throw e;
    }
  }

  listFaculties(i: string) { return this.prisma.faculty.findMany({ where: { institutionId: i }, orderBy: { name: 'asc' } }); }
  createFaculty(a: AuthUser, dto: CreateFacultyDto) {
    return this.run(a, 'faculty.create', 'Faculty', async (tx) => ({ after: await tx.faculty.create({ data: { ...dto, institutionId: a.institutionId } }) }));
  }
  updateFaculty(a: AuthUser, id: string, dto: UpdateFacultyDto) {
    return this.run(a, 'faculty.update', 'Faculty', async (tx) => {
      const before = await tx.faculty.findFirst({ where: { id, institutionId: a.institutionId } });
      if (!before) throw new NotFoundException();
      return { before, after: await tx.faculty.update({ where: { id }, data: dto }) };
    });
  }

  listDepartments(i: string) { return this.prisma.department.findMany({ where: { institutionId: i }, orderBy: { name: 'asc' } }); }
  createDepartment(a: AuthUser, dto: CreateDepartmentDto) {
    return this.run(a, 'department.create', 'Department', async (tx) => {
      const f = await tx.faculty.findFirst({ where: { id: dto.facultyId, institutionId: a.institutionId } });
      if (!f) throw new BadRequestException('Unknown faculty');
      return { after: await tx.department.create({ data: { ...dto, institutionId: a.institutionId } }) };
    });
  }
  updateDepartment(a: AuthUser, id: string, dto: UpdateDepartmentDto) {
    return this.run(a, 'department.update', 'Department', async (tx) => {
      const before = await tx.department.findFirst({ where: { id, institutionId: a.institutionId } });
      if (!before) throw new NotFoundException();
      return { before, after: await tx.department.update({ where: { id }, data: dto }) };
    });
  }

  listProgrammes(i: string) { return this.prisma.programme.findMany({ where: { institutionId: i }, orderBy: { name: 'asc' } }); }
  createProgramme(a: AuthUser, dto: CreateProgrammeDto) {
    return this.run(a, 'programme.create', 'Programme', async (tx) => {
      const d = await tx.department.findFirst({ where: { id: dto.departmentId, institutionId: a.institutionId } });
      if (!d) throw new BadRequestException('Unknown department');
      return { after: await tx.programme.create({ data: { ...dto, institutionId: a.institutionId } }) };
    });
  }
  updateProgramme(a: AuthUser, id: string, dto: UpdateProgrammeDto) {
    return this.run(a, 'programme.update', 'Programme', async (tx) => {
      const before = await tx.programme.findFirst({ where: { id, institutionId: a.institutionId } });
      if (!before) throw new NotFoundException();
      return { before, after: await tx.programme.update({ where: { id }, data: dto }) };
    });
  }
}
