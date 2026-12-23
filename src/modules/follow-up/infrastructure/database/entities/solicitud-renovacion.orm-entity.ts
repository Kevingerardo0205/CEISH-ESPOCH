import {
  Entity,
  Column,
  ManyToOne,
  JoinColumn,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { ProtocolOrmEntity } from '../../../../protocols/infrastructure/database/protocol.entity.orm';
import { EstadoSolicitudRenovacion } from '../../../domain/solicitud-renovacion.enums';

/**
 * TSK-016-SG14 — spec-003 RF-16.1 a RF-16.3 (v1.7.54, decisión 127).
 * Tabla creada por la migración 2000000000023. UNIQUE parcial sobre
 * (protocolo_id, fecha_vencimiento_aprobacion) WHERE estado IN
 * ('SOLICITADA','EN_PLENO','APROBADA') se aplica en la base.
 */
@Entity({ name: 'solicitudes_renovacion', schema: 'seguimiento' })
export class SolicitudRenovacionOrmEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'protocolo_id' })
  protocoloId!: number;

  @ManyToOne(() => ProtocolOrmEntity)
  @JoinColumn({ name: 'protocolo_id' })
  protocolo!: Relation<ProtocolOrmEntity>;

  @Column({ name: 'version_id' })
  versionId!: number;

  @Column({ name: 'fecha_vencimiento_aprobacion', type: 'date' })
  fechaVencimientoAprobacion!: string;

  @Column({
    name: 'fecha_solicitud',
    type: 'timestamp with time zone',
    default: () => 'NOW()',
  })
  fechaSolicitud!: Date;

  @Column({
    name: 'estado',
    type: 'varchar',
    length: 30,
    default: EstadoSolicitudRenovacion.SOLICITADA,
  })
  estado!: EstadoSolicitudRenovacion;

  @Column({ name: 'convocatoria_id', type: 'uuid', nullable: true })
  convocatoriaId!: string | null;

  @Column({ name: 'convocatoria_protocolo_id', type: 'uuid', nullable: true })
  convocatoriaProtocoloId!: string | null;

  @Column({ name: 'observaciones', type: 'text', nullable: true })
  observaciones!: string | null;

  @Column({ name: 'archivo_anexo25_clave', type: 'varchar', length: 500 })
  archivoAnexo25Clave!: string;

  @Column({ name: 'solicitada_por' })
  solicitadaPor!: number;

  @Column({ name: 'pronunciada_por', type: 'integer', nullable: true })
  pronunciadaPor!: number | null;

  @Column({ name: 'pronunciamiento_motivo', type: 'text', nullable: true })
  pronunciamientoMotivo!: string | null;

  @Column({
    name: 'fecha_pronunciamiento',
    type: 'timestamp with time zone',
    nullable: true,
  })
  fechaPronunciamiento!: Date | null;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamp with time zone',
  })
  createdAt!: Date;

  @UpdateDateColumn({
    name: 'updated_at',
    type: 'timestamp with time zone',
  })
  updatedAt!: Date;
}
