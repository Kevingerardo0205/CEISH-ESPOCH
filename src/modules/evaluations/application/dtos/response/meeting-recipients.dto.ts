import { ApiProperty } from '@nestjs/swagger';
import {
  CALL_MEMBER_ROLES,
  type CallMemberRole,
} from '../../services/meeting-recipients.service';

/** TSK-009-N29 (RF-09.7): una persona convocada, sin correo. */
export class MeetingRecipientDto {
  @ApiProperty({ example: 12 })
  userId!: number;

  @ApiProperty({ example: 'Nombre Apellido' })
  fullName!: string;

  @ApiProperty({ enum: CALL_MEMBER_ROLES, isArray: true })
  roles!: CallMemberRole[];
}

export class MeetingRecipientsDto {
  @ApiProperty({ example: 6 })
  total!: number;

  @ApiProperty({ type: () => [MeetingRecipientDto] })
  recipients!: MeetingRecipientDto[];
}

export class MeetingRecipientsResponseDto {
  @ApiProperty({ example: 200 })
  statusCode!: number;

  @ApiProperty({ example: 'Convocados obtenidos exitosamente' })
  message!: string;

  @ApiProperty({ type: () => MeetingRecipientsDto })
  data!: MeetingRecipientsDto;
}
