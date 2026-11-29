import { Entity, Column, ManyToOne, JoinColumn } from 'typeorm';
import type { Relation } from 'typeorm';
import { ProtocolOrmEntity } from './protocol.entity.orm';
import { RequirementStatus } from '../../domain/enums/requirement-status.enum';
import { BaseOrmEntity } from '../../../../shared/db/base.entity.orm';

@Entity({ name: 'protocolo_requisitos', schema: 'public' })
export class ProtocolRequirementOrmEntity extends BaseOrmEntity {
  @Column({ name: 'codigo_requisito', length: 50 })
  requirementCode!: string;

  @Column({ name: 'nombre_requisito', length: 255 })
  requirementName!: string;

  @Column({
    name: 'estado',
    type: 'enum',
    enum: RequirementStatus,
    default: RequirementStatus.NO_PRESENTADO,
  })
  status!: RequirementStatus;

  @Column({ name: 'numero_paginas', default: 0 })
  pageCount!: number;

  @Column({ name: 'observaciones', type: 'text', nullable: true })
  observations?: string;

  @ManyToOne(() => ProtocolOrmEntity, (protocol) => protocol.checklist)
  @JoinColumn({ name: 'protocolo_id' })
  protocol!: Relation<ProtocolOrmEntity>;

  @Column({ name: 'protocolo_id' })
  protocolId!: number;

  @Column({ name: 'version_id', type: 'integer', nullable: true })
  versionId?: number | null;

  /** TSK-015-N28-4 (RF-14.4, v1.7.4): solicitud de la Secretaría sobre esta fila; NULL si no hay. */
  @Column({
    name: 'solicitud_tipo',
    type: 'varchar',
    length: 20,
    nullable: true,
  })
  solicitudTipo?: 'CORREGIR' | 'AGREGAR' | null;

  @Column({
    name: 'solicitud_origen',
    type: 'varchar',
    length: 20,
    nullable: true,
  })
  solicitudOrigen?: 'RECEPCION' | 'CARTA' | null;

  @Column({ name: 'solicitado_por', type: 'integer', nullable: true })
  solicitadoPor?: number | null;

  @Column({ name: 'solicitado_en', type: 'timestamptz', nullable: true })
  solicitadoEn?: Date | null;
}
