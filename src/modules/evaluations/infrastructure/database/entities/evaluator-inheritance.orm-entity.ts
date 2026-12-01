import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
} from 'typeorm';
import type { OmittedEvaluatorReason } from '../../../application/use-cases/inherit-evaluators.use-case';

/** Momento en que se omitió a un evaluador: al crear la versión o al activarla. */
export type EvaluatorOmissionStage = 'COPIA' | 'ACTIVACION';

/**
 * Registro de la herencia de evaluadores (TSK-015-N28-6c-1, spec-003 RF-14.15): una fila por
 * evaluador de origen de la versión nueva. Sin omisión, `omissionReason` y `omissionStage` son NULL.
 * No extiende BaseOrmEntity: la tabla no tiene updated_at ni eliminado_en.
 */
@Entity({ schema: 'evaluacion', name: 'herencia_evaluadores' })
export class EvaluatorInheritanceOrmEntity {
  @PrimaryGeneratedColumn()
  id: number;

  /** Versión nueva que hereda. */
  @Column({ name: 'version_id', type: 'integer' })
  versionId: number;

  @Column({ name: 'evaluador_id', type: 'integer' })
  evaluatorId: number;

  /** Asignación de la versión anterior de la que parte la herencia. */
  @Column({ name: 'asignacion_origen_id', type: 'integer' })
  sourceAssignmentId: number;

  @Column({ name: 'perfil_id', type: 'integer', nullable: true })
  profileId: number | null;

  @Column({
    name: 'motivo_omision',
    type: 'varchar',
    length: 30,
    nullable: true,
  })
  omissionReason: OmittedEvaluatorReason | null;

  @Column({ name: 'momento', type: 'varchar', length: 20, nullable: true })
  omissionStage: EvaluatorOmissionStage | null;

  @CreateDateColumn({ name: 'creado_en', type: 'timestamptz' })
  createdAt: Date;
}
