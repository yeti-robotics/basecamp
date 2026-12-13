import { IsString, Matches, MaxLength } from 'class-validator';

// Fits inside Discord's embed description limit with room for formatting.
export class WikiRequestDto {
  @IsString()
  @Matches(/\S/, { message: 'Wiki page title is required' })
  @MaxLength(256)
  pageTitle!: string;
}
