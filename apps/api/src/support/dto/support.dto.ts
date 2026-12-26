import { IsString, MaxLength, MinLength } from 'class-validator';

export const TICKET_BODY_MAX = 4000;
export const TICKET_SUBJECT_MAX = 120;

export class CreateTicketDto {
  @IsString()
  @MinLength(3)
  @MaxLength(TICKET_SUBJECT_MAX)
  subject!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(TICKET_BODY_MAX)
  body!: string;
}

export class ReplyTicketDto {
  @IsString()
  @MinLength(1)
  @MaxLength(TICKET_BODY_MAX)
  body!: string;
}
