import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { extractPgErrorText } from './deck-pg-error.util';
import type {
  CreateDeckFolderDto,
  DeckFolderNodeDto,
  DeckFolderTreeNodeDto,
  DeckFolderTreeResponseDto,
  UpdateDeckFolderDto,
} from './dto/deck-folder.dto';

const MAX_FOLDER_DEPTH = 5;
const INT32_MAX = 2_147_483_647;

@Injectable()
export class DeckFoldersService {
  constructor(private readonly prisma: PrismaService) {}

  async listTree(userId: string): Promise<DeckFolderTreeResponseDto> {
    const [folders, deckCounts] = await Promise.all([
      this.prisma.deckFolder.findMany({
        where: { ownerUserId: userId },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          name: true,
          parentId: true,
          position: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      this.prisma.deck.groupBy({
        by: ['folderId'],
        where: {
          ownerUserId: userId,
          kind: 'USER',
          isPublicationSnapshot: false,
          archivedAt: null,
          folderId: { not: null },
        },
        _count: { _all: true },
      }),
    ]);

    const deckCountMap = new Map<string, number>();
    for (const row of deckCounts) {
      if (row.folderId) {
        deckCountMap.set(row.folderId, row._count._all);
      }
    }

    const nodeMap = new Map<string, DeckFolderTreeNodeDto>();
    for (const folder of folders) {
      nodeMap.set(folder.id, {
        id: folder.id,
        name: folder.name,
        parentId: folder.parentId,
        position: folder.position,
        depth: 1,
        deckCount: deckCountMap.get(folder.id) ?? 0,
        createdAt: folder.createdAt,
        updatedAt: folder.updatedAt,
        children: [],
      });
    }

    const roots: DeckFolderTreeNodeDto[] = [];
    for (const folder of folders) {
      const node = nodeMap.get(folder.id);
      if (!node) {
        continue;
      }
      if (folder.parentId && nodeMap.has(folder.parentId)) {
        nodeMap.get(folder.parentId)?.children.push(node);
      } else {
        roots.push(node);
      }
    }

    const assignDepth = (nodes: DeckFolderTreeNodeDto[], depth: number): void => {
      for (const node of nodes) {
        node.depth = depth;
        if (node.children.length > 0) {
          assignDepth(node.children, depth + 1);
        }
      }
    };
    assignDepth(roots, 1);

    return { items: roots };
  }

  async create(userId: string, dto: CreateDeckFolderDto): Promise<DeckFolderNodeDto> {
    const parentId = dto.parentId ?? null;

    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`;

        let depth = 1;
        if (parentId !== null) {
          const allFolders = await tx.deckFolder.findMany({
            where: { ownerUserId: userId },
            select: { id: true, parentId: true },
          });
          const parentMap = new Map(allFolders.map((f) => [f.id, f.parentId]));
          if (!parentMap.has(parentId)) {
            throw new NotFoundException('Không tìm thấy thư mục cha');
          }

          const parentDepth = this.computeDepthFromMap(parentId, parentMap);
          depth = parentDepth + 1;
          if (depth > MAX_FOLDER_DEPTH) {
            throw new UnprocessableEntityException('Độ sâu thư mục không được vượt quá 5 cấp');
          }
        }

        let position = dto.position;
        if (position === undefined) {
          const maxSibling = await tx.deckFolder.aggregate({
            where: { ownerUserId: userId, parentId },
            _max: { position: true },
          });
          position =
            maxSibling._max.position === null
              ? 0
              : Math.min(maxSibling._max.position + 1, INT32_MAX);
        }

        const created = await tx.deckFolder.create({
          data: {
            ownerUserId: userId,
            name: dto.name,
            parentId,
            position,
          },
          select: {
            id: true,
            name: true,
            parentId: true,
            position: true,
            createdAt: true,
            updatedAt: true,
          },
        });

        return {
          ...created,
          depth,
          deckCount: 0,
        };
      });
    } catch (error) {
      this.rethrowMappedFolderError(error);
    }
  }

  async update(
    userId: string,
    folderId: string,
    dto: UpdateDeckFolderDto,
  ): Promise<DeckFolderNodeDto> {
    if (dto.name === undefined && dto.parentId === undefined && dto.position === undefined) {
      throw new BadRequestException('Cần cung cấp ít nhất một trường để cập nhật thư mục');
    }

    if (dto.parentId === folderId) {
      throw new UnprocessableEntityException('Thư mục không thể là thư mục cha của chính nó');
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`;

        const allFolders = await tx.deckFolder.findMany({
          where: { ownerUserId: userId },
          select: { id: true, parentId: true },
        });
        const parentMap = new Map(allFolders.map((f) => [f.id, f.parentId]));
        if (!parentMap.has(folderId)) {
          throw new NotFoundException('Không tìm thấy thư mục');
        }

        if (dto.parentId !== undefined && dto.parentId !== null) {
          if (!parentMap.has(dto.parentId)) {
            throw new NotFoundException('Không tìm thấy thư mục cha');
          }

          // Check cycle before update
          let cursor: string | null | undefined = dto.parentId;
          const visited = new Set<string>();
          let parentDepth = 0;
          while (cursor) {
            if (cursor === folderId) {
              throw new UnprocessableEntityException(
                'Không thể di chuyển thư mục vào chính thư mục con của nó (phát hiện vòng lặp)',
              );
            }
            if (visited.has(cursor)) {
              break;
            }
            visited.add(cursor);
            parentDepth += 1;
            cursor = parentMap.get(cursor) ?? null;
          }

          const subtreeHeight = this.computeSubtreeHeight(folderId, allFolders);
          if (parentDepth + subtreeHeight > MAX_FOLDER_DEPTH) {
            throw new UnprocessableEntityException('Độ sâu thư mục không được vượt quá 5 cấp');
          }
        }

        const updated = await tx.deckFolder.update({
          where: { id: folderId },
          data: {
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.parentId !== undefined ? { parentId: dto.parentId } : {}),
            ...(dto.position !== undefined ? { position: dto.position } : {}),
          },
          select: {
            id: true,
            name: true,
            parentId: true,
            position: true,
            createdAt: true,
            updatedAt: true,
          },
        });

        parentMap.set(updated.id, updated.parentId);
        const depth = this.computeDepthFromMap(updated.id, parentMap);
        const deckCount = await tx.deck.count({
          where: {
            ownerUserId: userId,
            folderId: updated.id,
            kind: 'USER',
            isPublicationSnapshot: false,
            archivedAt: null,
          },
        });

        return {
          ...updated,
          depth,
          deckCount,
        };
      });
    } catch (error) {
      this.rethrowMappedFolderError(error);
    }
  }

  async remove(userId: string, folderId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`;

      const existing = await tx.deckFolder.findFirst({
        where: { id: folderId, ownerUserId: userId },
        select: { id: true },
      });
      if (!existing) {
        throw new NotFoundException('Không tìm thấy thư mục');
      }

      const childFolderCount = await tx.deckFolder.count({
        where: { ownerUserId: userId, parentId: folderId },
      });
      if (childFolderCount > 0) {
        throw new UnprocessableEntityException(
          'Không thể xóa thư mục đang chứa thư mục con. Vui lòng xóa hoặc di chuyển thư mục con trước',
        );
      }

      // Preserve all decks inside this folder by detaching them back to root (also backed by ON DELETE SET NULL).
      await tx.deck.updateMany({
        where: { ownerUserId: userId, folderId },
        data: { folderId: null },
      });

      await tx.deckFolder.delete({
        where: { id: folderId },
      });
    });
  }

  private computeDepthFromMap(folderId: string, parentMap: Map<string, string | null>): number {
    let depth = 0;
    let cursor: string | null | undefined = folderId;
    const visited = new Set<string>();
    while (cursor && !visited.has(cursor) && depth < 64) {
      visited.add(cursor);
      depth += 1;
      cursor = parentMap.get(cursor) ?? null;
    }
    return depth;
  }

  private computeSubtreeHeight(
    rootId: string,
    allFolders: Array<{ id: string; parentId: string | null }>,
  ): number {
    const childrenByParent = new Map<string, string[]>();
    for (const folder of allFolders) {
      if (folder.parentId) {
        const list = childrenByParent.get(folder.parentId) ?? [];
        list.push(folder.id);
        childrenByParent.set(folder.parentId, list);
      }
    }

    let maxHeight = 1;
    const stack: Array<{ id: string; height: number }> = [{ id: rootId, height: 1 }];
    const visited = new Set<string>();
    while (stack.length > 0) {
      const current = stack.pop();
      if (!current || visited.has(current.id)) {
        continue;
      }
      visited.add(current.id);
      if (current.height > maxHeight) {
        maxHeight = current.height;
      }
      const children = childrenByParent.get(current.id) ?? [];
      for (const childId of children) {
        stack.push({ id: childId, height: current.height + 1 });
      }
    }
    return maxHeight;
  }

  private rethrowMappedFolderError(error: unknown): never {
    if (
      error instanceof BadRequestException ||
      error instanceof NotFoundException ||
      error instanceof UnprocessableEntityException
    ) {
      throw error;
    }

    const pgText = extractPgErrorText(error);
    if (pgText.includes('Folder depth may not exceed 5 levels')) {
      throw new UnprocessableEntityException('Độ sâu thư mục không được vượt quá 5 cấp');
    }
    if (pgText.includes('Folder cycle detected')) {
      throw new UnprocessableEntityException(
        'Không thể di chuyển thư mục vào chính thư mục con của nó (phát hiện vòng lặp)',
      );
    }
    if (pgText.includes('A folder cannot be its own parent')) {
      throw new UnprocessableEntityException('Thư mục không thể là thư mục cha của chính nó');
    }
    if (pgText.includes('Parent folder must have the same owner')) {
      throw new NotFoundException('Không tìm thấy thư mục cha');
    }

    throw error;
  }
}
