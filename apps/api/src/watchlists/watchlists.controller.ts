import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { WatchlistsService } from './watchlists.service';

class WatchlistNameDto {
  @IsString() @MinLength(1) @MaxLength(50) name!: string;
}

class AddWatchlistItemDto {
  @IsString() @MinLength(1) @MaxLength(30) symbol!: string;
  @IsOptional() @IsString() exchange?: string;
  @IsOptional() @IsString() @MaxLength(200) notes?: string;
}

@ApiTags('Watchlists')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/watchlists')
export class WatchlistsController {
  constructor(private readonly watchlistsService: WatchlistsService) {}

  @Get()
  @ApiOperation({ summary: 'List user watchlists' })
  list(@Req() req: { user: AuthenticatedUser }) {
    return this.watchlistsService.list(req.user.sub);
  }

  @Post()
  @ApiOperation({ summary: 'Create watchlist' })
  create(@Req() req: { user: AuthenticatedUser }, @Body() dto: WatchlistNameDto) {
    return this.watchlistsService.create(req.user.sub, dto.name);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read watchlist and items' })
  getById(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.watchlistsService.getById(req.user.sub, id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Rename watchlist' })
  rename(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: WatchlistNameDto) {
    return this.watchlistsService.rename(req.user.sub, id, dto.name);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete watchlist' })
  remove(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.watchlistsService.remove(req.user.sub, id);
  }

  @Post(':id/items')
  @ApiOperation({ summary: 'Add instrument to watchlist' })
  addItem(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: AddWatchlistItemDto) {
    return this.watchlistsService.addItem(req.user.sub, id, dto);
  }

  @Delete(':id/items/:itemId')
  @ApiOperation({ summary: 'Remove instrument from watchlist' })
  removeItem(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Param('itemId') itemId: string) {
    return this.watchlistsService.removeItem(req.user.sub, id, itemId);
  }
}
