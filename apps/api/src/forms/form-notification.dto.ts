import { IsString, Matches, MaxLength } from 'class-validator';

// Lengths stay inside Discord's embed limits (title 256, field name 256, field value 1024).
export class FormNotificationDto {
  @IsString()
  @Matches(/\S/, { message: 'Form title is required' })
  @MaxLength(200)
  formTitle!: string;

  @IsString()
  @Matches(/\S/, { message: 'Field label is required' })
  @MaxLength(256)
  fieldLabel!: string;

  @IsString()
  @MaxLength(1024)
  fieldValue!: string;
}
