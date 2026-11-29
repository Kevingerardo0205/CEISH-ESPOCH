import { ProtocolRequirementOrmEntity } from '../../infrastructure/database/protocol-requirement.entity.orm';

export class RequirementMapper {
  /**
   * Filas del checklist que pertenecen a la versión indicada (TSK-015-N28-3, RF-14.4 v1.7.3).
   * Sin versión (null o undefined) devuelve []: nunca mezcla versiones.
   */
  static delaVersion(
    rows: ProtocolRequirementOrmEntity[] | null | undefined,
    versionId: number | null | undefined,
  ): ProtocolRequirementOrmEntity[] {
    if (!rows || versionId == null) return [];
    return rows.filter((row) => row.versionId === versionId);
  }

  static toResponse(orm: ProtocolRequirementOrmEntity) {
    if (!orm) return null;
    return {
      id: orm.id,
      code: orm.requirementCode,
      name: orm.requirementName,
      status: orm.status,
      pageCount: orm.pageCount,
      observations: orm.observations,
    };
  }
}
