import { PickType } from '@nestjs/swagger';
import { CreateMeetingDto } from './create-meeting.dto';

/** TSK-009-N29 (RF-09.7): la misma selección, con las mismas validaciones, que el POST /meetings. */
export class MeetingRecipientsPreviewDto extends PickType(CreateMeetingDto, [
  'protocolVersionIds',
  'followUpReportIds',
  'renewalRequestIds',
] as const) {}
