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
import { AgendaEntregableOrmEntity } from './agenda-entregable.orm-entity';
import { PronunciamientoInformeSeguimiento } from '../../../domain/agenda-entregable.enums';

/**
 * TSK-016-SG06 — spec-003 RF-15.2 (v1.7.33). Tabla creada por la migración 2000000000009.
 * Sin convocatoria_id (se decide en SG08). Índice único parcial por hito sin pronunciamiento.
 */
@Entity({ name: 'informes_entregados', schema: 'seguimiento' })
export class InformeEntregadoOrmEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'agenda_entregable_id' })
  agendaEntregableId!: number;

  @ManyToOne(() => AgendaEntregableOrmEntity)
  @JoinColumn({ name: 'agenda_entregable_id' })
  agendaEntregable!: Relation<AgendaEntregableOrmEntity>;

  @Column({ name: 'protocolo_id' })
  protocoloId!: number;

  @ManyToOne(() => ProtocolOrmEntity)
  @JoinColumn({ name: 'protocolo_id' })
  protocolo!: Relation<ProtocolOrmEntity>;

  @Column({ name: 'subido_por' })
  subidoPor!: number;

  @Column({ name: 'ruta_archivo', length: 500 })
  rutaArchivo!: string;

  @Column({ name: 'fecha_entrega', type: 'timestamp', default: () => 'now()' })
  fechaEntrega!: Date;

  @Column({
    name: 'pronunciamiento',
    type: 'varchar',
    length: 30,
    nullable: true,
  })
  pronunciamiento!: PronunciamientoInformeSeguimiento | null;

  @Column({ name: 'fecha_pronunciamiento', type: 'timestamp', nullable: true })
  fechaPronunciamiento!: Date | null;

  /** TSK-016-SG09b (migración 2000000000014). */
  @Column({ name: 'observaciones_pleno', type: 'text', nullable: true })
  observacionesPleno!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp' })
  updatedAt!: Date;
}
