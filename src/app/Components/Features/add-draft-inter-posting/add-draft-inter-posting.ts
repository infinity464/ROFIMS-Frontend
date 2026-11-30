import { Component, OnInit } from '@angular/core';
import { SendingRemarkTypeOptions, sendingRemarkTypeLabel, sendingRemarkError } from '@/models/sending-remark-type';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { UserMenuService } from '@/services/user-menu.service';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { DatePickerModule } from 'primeng/datepicker';
import { SelectModule } from 'primeng/select';
import { MultiSelectModule } from 'primeng/multiselect';
import { DialogModule } from 'primeng/dialog';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { TooltipModule } from 'primeng/tooltip';
import { Toast } from 'primeng/toast';
import { MessageService, ConfirmationService } from 'primeng/api';
import { EmployeeListService } from '@/services/employee-list.service';
import { PostingService } from '@/services/posting.service';
import { SharedService } from '@/shared/services/shared-service';
import { FlexibleDateDirective } from '@/shared/directives/flexible-date.directive';
import { EmployeeList } from '@/models/employee-list.model';
import { DraftInterPostingMasterDto, DraftInterPostingMasterWithDetailsDto, DraftInterPostingDetailDto } from '@/models/posting.model';
import { DraftPostingStatusOptions } from '@/models/enums';
import { MasterBasicSetupService } from '@/Components/basic-setup/shared/services/MasterBasicSetupService';
import { IdentityUserMemberTypeAccessService } from '@/services/identity-user-member-type-access.service';

@Component({
    selector: 'app-add-draft-inter-posting',
    standalone: true,
    imports: [
        CommonModule,
        FormsModule,
        TableModule,
        ButtonModule,
        InputTextModule,
        DatePickerModule, FlexibleDateDirective,
        SelectModule,
        MultiSelectModule,
        DialogModule,
        ConfirmDialogModule,
        TooltipModule,
        Toast
    ],
    providers: [MessageService, ConfirmationService],
    templateUrl: './add-draft-inter-posting.html',
    styleUrl: './add-draft-inter-posting.scss'
})
export class AddDraftInterPostingComponent implements OnInit {
    remarkTypeOptions = SendingRemarkTypeOptions;
    remarkTypeLabel = sendingRemarkTypeLabel;
    savingRemarkId: number | null = null;

    get canCorrectInterPostingRemark(): boolean {
        const master = this.draftMastersList.find(m => m.id === this.editDraftId);
        return this.canUpdate && !!master && !master.hasNoteSheet;
    }

    saveInterPostingRemark(row: DraftInterPostingDetailDto): void {
        if (!this.canCorrectInterPostingRemark || this.savingRemarkId != null) return;
        const error = sendingRemarkError(row.interPostingRemark, row.interPostingRemarkType);
        if (error) {
            this.messageService.add({ severity: 'warn', summary: 'Remark', detail: error });
            return;
        }
        this.savingRemarkId = row.id;
        this.postingService.updateDraftInterPostingDetails([{
            id: row.id, transferRabUnitId: row.transferRabUnitId, remarks: row.remarks,
            interPostingRemark: row.interPostingRemark?.trim() || null,
            interPostingRemarkType: row.interPostingRemarkType ?? null, updateInterPostingRemark: true
        }]).subscribe({
            next: () => {
                this.savingRemarkId = null;
                this.messageService.add({ severity: 'success', summary: 'Saved', detail: 'Inter-posting remark updated.' });
            },
            error: err => {
                this.savingRemarkId = null;
                this.messageService.add({ severity: 'error', summary: 'Save failed',
                    detail: err?.error?.description || err?.error?.message || 'Unable to update inter-posting remark.' });
            }
        });
    }

    draftPostingDate: Date | null = null;
    draftPostingListNo = '';
    list: EmployeeList[] = [];
    selectedRows: EmployeeList[] = [];
    loading = false;
    saving = false;
    draftMastersList: DraftInterPostingMasterDto[] = [];
    loadingMasters = false;
    /** Edit mode: loaded draft id and data */
    editDraftId: number | null = null;
    editDraft: DraftInterPostingMasterWithDetailsDto | null = null;
    editDraftStatus = '';
    draftPostingStatusOptions = DraftPostingStatusOptions;
    canView = true;
    canInsert = true;
    canUpdate = true;
    canDelete = true;

    showEmployeeModal = false;
    employeeModalTitle = '';
    employeeModalList: DraftInterPostingDetailDto[] = [];
    employeeModalLoading = false;
    /** Master being previewed + whether its notesheet exists (removal allowed only before notesheet). */
    employeeModalMasterId: number | null = null;
    employeeModalHasNoteSheet = false;
    /** Detail id currently being removed (for per-row button loading state). */
    removingMemberId: number | null = null;
    /** Employee id currently being removed from the draft top list (per-row loading state). */
    removingEmployeeId: number | null = null;
    /** Draft master id currently being deleted (for per-row button loading state). */
    deletingDraftId: number | null = null;

    /** All active Member Types (CommonCode 'EmployeeType'); `memberTypeOptions` exposes the accessible subset. */
    allMemberTypeOptions: { label: string; value: number }[] = [];
    selectedMemberTypeIds: number[] = [];
    /** Previous selection — lets onMemberTypeChange tell an add apart from a remove. */
    private prevMemberTypeIds: number[] = [];
    /** Member types that must be selected/cleared together (all-or-none), matched
     *  by English label so it works regardless of DB code ids. Officer is NOT here,
     *  so it stays independently selectable. */
    private static readonly GROUPED_MEMBER_TYPE_LABELS = ['dad', 'ors', 'civil'];
    /** Member type ids the logged-in user may access (null = not yet resolved / unrestricted). */
    allowedMemberTypeIds: number[] | null = null;

    constructor(
        private employeeListService: EmployeeListService,
        private postingService: PostingService,
        private sharedService: SharedService,
        private messageService: MessageService,
        private _router: Router,
        private _userMenuService: UserMenuService,
        private masterBasicSetupService: MasterBasicSetupService,
        private memberTypeAccess: IdentityUserMemberTypeAccessService,
        private confirmationService: ConfirmationService
    ) {}

    ngOnInit(): void {
        const _perms = this._userMenuService.getPermissionsByRoute(this._router.url);
        this.canView = _perms.canView;
        this.canInsert = _perms.canInsert;
        this.canUpdate = _perms.canUpdate;
        this.canDelete = _perms.canDelete;
        this.loadCurrentUserMemberTypePermissions();
        this.loadData();
        this.loadDraftMasters();
        this.loadMemberTypes();
    }

    /** Dropdown options limited to the user's accessible member types (all if not resolved). */
    get memberTypeOptions(): { label: string; value: number }[] {
        if (this.allowedMemberTypeIds == null) return this.allMemberTypeOptions;
        const allowed = this.allowedMemberTypeIds;
        return this.allMemberTypeOptions.filter((o) => allowed.includes(o.value));
    }

    /** Resolve the current user's accessible member type ids.
     *  Shows the cached set first (no blank flash), then ALWAYS refetches from the API so
     *  admin changes to this user's accessible member types take effect without a re-login
     *  (cacheForUser also refreshes the shared localStorage cache). */
    private loadCurrentUserMemberTypePermissions(): void {
        const userId = this.sharedService.getCurrentUserId?.() ?? null;
        if (!userId) { this.allowedMemberTypeIds = null; return; }
        this.allowedMemberTypeIds = this.memberTypeAccess.getCachedMemberTypeIds(userId);
        this.memberTypeAccess.cacheForUser(userId).subscribe({
            next: (ids) => { this.allowedMemberTypeIds = Array.isArray(ids) ? ids : []; },
            error: () => { /* network error: keep whatever cached value we already have */ }
        });
    }

    /** Display name for a member type id (from the loaded EmployeeType options). */
    memberTypeName(id: number | null | undefined): string {
        if (id == null) return '-';
        return this.allMemberTypeOptions.find((o) => o.value === id)?.label ?? '-';
    }

    /** True if an employee's member type is within the user's accessible set (no restriction when unresolved). */
    isAccessibleMemberType(id: number | null | undefined): boolean {
        if (this.allowedMemberTypeIds == null) return true;
        if (id == null) return false;
        return this.allowedMemberTypeIds.includes(id);
    }

    /** True if a saved draft's member types overlap the user's accessible set.
     *  Untagged (legacy) drafts and unresolved access are treated as visible. */
    isDraftAccessible(employeeTypeIds: string | null | undefined): boolean {
        if (this.allowedMemberTypeIds == null) return true;
        const ids = this.parseMemberTypeIds(employeeTypeIds);
        if (ids.length === 0) return true;
        const allowed = this.allowedMemberTypeIds;
        return ids.some((id) => allowed.includes(id));
    }

    /** Saved drafts limited to those whose member types the user may access (for the list table).
     *  Keeps the full `draftMastersList` intact for duplicate-check + list-no sequencing. */
    get visibleDraftMasters(): DraftInterPostingMasterDto[] {
        return this.draftMastersList.filter((m) => this.isDraftAccessible(m.employeeTypeIds));
    }

    /** Load active Member Types (CommonCode CodeType = 'EmployeeType') for the multi-select. */
    loadMemberTypes(): void {
        this.masterBasicSetupService.getAllByType('EmployeeType').subscribe({
            next: (data: any[]) => {
                this.allMemberTypeOptions = (data ?? [])
                    .filter((c) => c.status !== false)
                    .map((c) => ({ label: c.codeValueEN || c.codeValueBN || String(c.codeId), value: c.codeId }));
            },
            error: () => { this.allMemberTypeOptions = []; }
        });
    }

    /** Parse comma-separated "1,2,3" into a number[] for the multi-select. */
    private parseMemberTypeIds(ids: string | null | undefined): number[] {
        if (!ids) return [];
        return ids.split(',').map((s) => parseInt(s.trim(), 10)).filter((n) => !isNaN(n));
    }

    get isEditMode(): boolean {
        return this.editDraftId != null;
    }

    /** Display list: employees in add mode, draft details in edit mode. */
    get displayList(): (EmployeeList | DraftInterPostingDetailDto)[] {
        if (this.isEditMode && this.editDraft?.details) {
            return this.editDraft.details;
        }
        // Show only employees whose member type the logged-in user may access.
        return this.list.filter((r) => this.isAccessibleMemberType(r.memberTypeId));
    }

    /** Save: create Draft Inter Posting (add) or update master (edit). */
    onSave(): void {
        if (this.isEditMode ? !this.canUpdate : !this.canInsert) {
            this.messageService.add({ severity: 'warn', summary: 'Permission Denied', detail: 'You do not have permission to perform this action.' });
            return;
        }
        if (!this.draftPostingDate) {
            this.messageService.add({ severity: 'warn', summary: 'Validation', detail: 'Please select a date.' });
            return;
        }
        const dateStr = this.formatDateForApi(this.draftPostingDate);
        if (!dateStr) {
            this.messageService.add({ severity: 'warn', summary: 'Validation', detail: 'Invalid date format.' });
            return;
        }

        if (!this.draftPostingListNo?.trim()) {
            this.messageService.add({ severity: 'warn', summary: 'Validation', detail: 'Please enter Draft Inter Posting List No.' });
            return;
        }

        // Member Type is mandatory
        if (!this.selectedMemberTypeIds || this.selectedMemberTypeIds.length === 0) {
            this.messageService.add({ severity: 'warn', summary: 'Validation', detail: 'Please select at least one Member Type.' });
            return;
        }

        // Duplicate check is WITHIN THE SAME CATEGORY (skip if editing the same record). Officer and
        // the DAD/ORs/Civil group have independent serials, so an identical number across categories
        // is fine. The number itself is authoritative on the server; this is a friendly pre-check.
        const trimmedNo = this.draftPostingListNo.trim();
        const currentIsOfficer = this.currentIsOfficer();
        const duplicate = this.draftMastersList.find(
            (m) => m.draftInterPostingNo?.toLowerCase() === trimmedNo.toLowerCase()
                && m.id !== this.editDraftId
                && this.masterIsOfficer(m) === currentIsOfficer
        );
        if (duplicate) {
            this.messageService.add({ severity: 'warn', summary: 'Duplicate', detail: `Draft Inter Posting List No "${trimmedNo}" already exists.` });
            return;
        }

        const employeeTypeIds = this.selectedMemberTypeIds.join(',');

        if (this.isEditMode && this.editDraftId) {
            this.saving = true;
            this.postingService.updateDraftInterPosting(this.editDraftId, trimmedNo, dateStr, this.editDraftStatus, employeeTypeIds).subscribe({
                next: (res: { statusCode?: number; description?: string }) => {
                    this.saving = false;
                    const ok = res?.statusCode === 200;
                    this.messageService.add({
                        severity: ok ? 'success' : 'warn',
                        summary: 'Update',
                        detail: res?.description ?? (ok ? 'Draft updated.' : 'Update failed.')
                    });
                    if (ok) {
                        this.onCancelEdit();
                        this.loadDraftMasters();
                    }
                },
                error: (err: { error?: { description?: string }; message?: string }) => {
                    this.saving = false;
                    this.messageService.add({ severity: 'error', summary: 'Update', detail: err?.error?.description ?? err?.message ?? 'Failed to update.' });
                }
            });
            return;
        }

        const employeeIds = this.selectedRows?.map((r) => r.employeeID) ?? [];
        if (employeeIds.length === 0) {
            this.messageService.add({ severity: 'warn', summary: 'Validation', detail: 'Please select at least one employee from the table.' });
            return;
        }

        const createdBy = this.sharedService.getCurrentUser() ?? 'system';
        this.saving = true;
        this.postingService.saveDraftInterPosting(trimmedNo, dateStr, employeeIds, createdBy, employeeTypeIds).subscribe({
            next: (res: { statusCode?: number; description?: string }) => {
                this.saving = false;
                const ok = res?.statusCode === 200;
                this.messageService.add({
                    severity: ok ? 'success' : 'warn',
                    summary: 'Save',
                    detail: res?.description ?? (ok ? 'Draft Inter Posting saved.' : 'Save failed.')
                });
                if (ok) {
                    this.loadData();
                    this.loadDraftMasters();
                    this.selectedRows = [];
                    this.selectedMemberTypeIds = [];
                    this.prevMemberTypeIds = [];
                    this.draftPostingDate = null;
                    this.draftPostingListNo = '';
                }
            },
            error: (err: { error?: { description?: string }; message?: string }) => {
                this.saving = false;
                this.messageService.add({ severity: 'error', summary: 'Save', detail: err?.error?.description ?? err?.message ?? 'Failed to save.' });
            }
        });
    }

    loadDraftMasters(): void {
        this.loadingMasters = true;
        this.postingService.getDraftInterPostingMasters().subscribe({
            next: (data: DraftInterPostingMasterDto[]) => {
                this.draftMastersList = data ?? [];
                this.loadingMasters = false;
                if (!this.isEditMode) this.generateDraftPostingListNo();
            },
            error: (err: any) => {
                this.loadingMasters = false;
            }
        });
    }

    /** Officer's CommonCode id (matched by English label), if present. */
    private getOfficerId(): number | undefined {
        return this.allMemberTypeOptions.find((o) => (o.label || '').trim().toLowerCase() === 'officer')?.value;
    }

    /** The DAD / ORs / Civil ids (matched by English label). */
    private getGroupIds(): number[] {
        return this.allMemberTypeOptions
            .filter((o) => AddDraftInterPostingComponent.GROUPED_MEMBER_TYPE_LABELS
                .includes((o.label || '').trim().toLowerCase()))
            .map((o) => o.value);
    }

    /** True when the current selection targets the Officer serial (any Officer type picked). */
    private currentIsOfficer(): boolean {
        const officerId = this.getOfficerId();
        return officerId != null && this.selectedMemberTypeIds.includes(officerId);
    }

    /** True when a saved master belongs to the Officer serial (from its stored employeeTypeIds). */
    private masterIsOfficer(m: DraftInterPostingMasterDto): boolean {
        const officerId = this.getOfficerId();
        if (officerId == null) return false;
        return this.parseMemberTypeIds(m.employeeTypeIds).includes(officerId);
    }

    /**
     * Member-type selection rules (mirrors Add Draft New Posting):
     *  - Officer and the DAD/ORs/Civil group are MUTUALLY EXCLUSIVE — a draft is
     *    for one category or the other, never both.
     *  - The group is all-or-none: checking any of DAD/ORs/Civil selects all three;
     *    unchecking any one clears all three.
     * After normalizing, the previewed list number is refreshed for the chosen
     * category (add mode), because Officer and Others have separate serials.
     */
    onMemberTypeChange(): void {
        const officerId = this.getOfficerId();
        const groupIds = this.getGroupIds();

        const selected = new Set(this.selectedMemberTypeIds);
        const prev = new Set(this.prevMemberTypeIds);
        const added = [...selected].filter((id) => !prev.has(id));

        const addedOfficer = officerId != null && added.includes(officerId);
        const addedGroup = added.some((id) => groupIds.includes(id));

        if (addedOfficer) {
            // Officer chosen → Officer only (clear the group).
            groupIds.forEach((id) => selected.delete(id));
            selected.add(officerId!);
        } else if (addedGroup) {
            // A group member chosen → whole group, and clear Officer.
            if (officerId != null) selected.delete(officerId);
            groupIds.forEach((id) => selected.add(id));
        } else {
            // A removal happened → keep the group all-or-none.
            const inGroup = groupIds.filter((id) => selected.has(id)).length;
            if (inGroup > 0 && inGroup < groupIds.length) {
                groupIds.forEach((id) => selected.delete(id));
            }
        }

        // Re-materialize preserving catalog order.
        this.selectedMemberTypeIds = this.allMemberTypeOptions
            .map((o) => o.value)
            .filter((v) => selected.has(v));
        this.prevMemberTypeIds = [...this.selectedMemberTypeIds];

        // The serial depends on the category, so refresh the preview (add mode only).
        if (!this.isEditMode) this.generateDraftPostingListNo();
    }

    /**
     * Preview of the next Draft Inter Posting List No as "<seq>/<year>" (e.g. 001/2026).
     * PREVIEW ONLY — the authoritative number is assigned by the server on save (it ignores the
     * value sent from the client). Officer and the other three member types (DAD/ORs/Civil) keep
     * SEPARATE per-year serials that each start at 001 and reset when the year rolls over, so this
     * mirrors the server: it counts only masters of the current year in the same (Officer / non-
     * Officer) bucket. Empty until a member type is chosen.
     */
    private generateDraftPostingListNo(): void {
        if (!this.selectedMemberTypeIds || this.selectedMemberTypeIds.length === 0) {
            this.draftPostingListNo = '';
            return;
        }
        const year = new Date().getFullYear();
        const isOfficer = this.currentIsOfficer();

        let maxSeq = 0;
        for (const m of this.draftMastersList) {
            const no = (m.draftInterPostingNo ?? '').trim();
            const match = /^(\d+)\/(\d{4})$/.exec(no);
            if (!match || parseInt(match[2], 10) !== year) continue;
            if (this.masterIsOfficer(m) !== isOfficer) continue;
            const seq = parseInt(match[1], 10);
            if (!isNaN(seq) && seq > maxSeq) maxSeq = seq;
        }

        this.draftPostingListNo = `${String(maxSeq + 1).padStart(3, '0')}/${year}`;
    }

    viewEmployees(row: DraftInterPostingMasterDto): void {
        if (!this.canView) return;
        this.employeeModalTitle = `Employees — ${row.draftInterPostingNo}`;
        this.employeeModalLoading = true;
        this.showEmployeeModal = true;
        this.employeeModalList = [];
        this.employeeModalMasterId = row.id;
        this.employeeModalHasNoteSheet = !!row.hasNoteSheet;

        this.postingService.getDraftInterPostingById(row.id).subscribe({
            next: (data: DraftInterPostingMasterWithDetailsDto) => {
                this.employeeModalList = data?.details ?? [];
                this.employeeModalLoading = false;
            },
            error: () => {
                this.employeeModalLoading = false;
                this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to load employees.' });
            }
        });
    }

    /** Delete a saved draft that has no members left (empty drafts cannot otherwise be removed). */
    deleteDraft(row: DraftInterPostingMasterDto): void {
        if (!this.canDelete) {
            this.messageService.add({ severity: 'warn', summary: 'Permission Denied', detail: 'You do not have permission to perform this action.' });
            return;
        }
        if (row.detailCount > 0) {
            this.messageService.add({ severity: 'warn', summary: 'Delete', detail: 'Only drafts with no members can be deleted.' });
            return;
        }
        this.confirmationService.confirm({
            header: 'Delete Draft',
            message: `Delete draft "${row.draftInterPostingNo}"? This cannot be undone.`,
            icon: 'pi pi-exclamation-triangle',
            acceptButtonProps: { label: 'Delete', severity: 'danger' },
            rejectButtonProps: { label: 'Cancel', severity: 'secondary', outlined: true },
            accept: () => this.doDeleteDraft(row)
        });
    }

    private doDeleteDraft(row: DraftInterPostingMasterDto): void {
        this.deletingDraftId = row.id;
        this.postingService.deleteDraftInterPosting(row.id).subscribe({
            next: (res: { statusCode?: number; description?: string }) => {
                this.deletingDraftId = null;
                const ok = (res?.statusCode ?? 200) === 200;
                this.messageService.add({
                    severity: ok ? 'success' : 'warn',
                    summary: 'Delete',
                    detail: res?.description ?? (ok ? 'Draft deleted.' : 'Delete failed.')
                });
                if (ok) {
                    if (this.editDraftId === row.id) this.onCancelEdit();
                    this.loadDraftMasters();
                }
            },
            error: (err: { error?: { description?: string }; message?: string }) => {
                this.deletingDraftId = null;
                this.messageService.add({ severity: 'error', summary: 'Delete', detail: err?.error?.description ?? err?.message ?? 'Failed to delete.' });
            }
        });
    }

    /** Remove an employee from the inter-posting draft top list (add mode). Clears their
     *  sending status so they leave this list and return to the Presently Serving list. */
    removeFromDraftList(row: EmployeeList): void {
        if (!this.canDelete) {
            this.messageService.add({ severity: 'warn', summary: 'Permission Denied', detail: 'You do not have permission to perform this action.' });
            return;
        }
        const name = row.fullNameEN || 'this member';
        this.confirmationService.confirm({
            header: 'Remove from Draft',
            message: `Remove ${name} from the list? They will return to the Presently Serving list.`,
            icon: 'pi pi-exclamation-triangle',
            acceptButtonProps: { label: 'Remove', severity: 'danger' },
            rejectButtonProps: { label: 'Cancel', severity: 'secondary', outlined: true },
            accept: () => this.doRemoveFromDraftList(row)
        });
    }

    private doRemoveFromDraftList(row: EmployeeList): void {
        this.removingEmployeeId = row.employeeID;
        // Empty status = "not sent"; the member becomes available again in Presently Serving.
        this.employeeListService.setIsSendingNotesheetStatus(row.employeeID, '').subscribe({
            next: (res: { statusCode?: number; description?: string }) => {
                this.removingEmployeeId = null;
                const ok = (res?.statusCode ?? 200) === 200;
                this.messageService.add({
                    severity: ok ? 'success' : 'warn',
                    summary: 'Remove',
                    detail: res?.description ?? (ok ? 'Member returned to Presently Serving list.' : 'Remove failed.')
                });
                if (ok) {
                    this.selectedRows = this.selectedRows.filter((r) => r.employeeID !== row.employeeID);
                    this.loadData();
                }
            },
            error: (err: { error?: { description?: string }; message?: string }) => {
                this.removingEmployeeId = null;
                this.messageService.add({ severity: 'error', summary: 'Remove', detail: err?.error?.description ?? err?.message ?? 'Failed to remove.' });
            }
        });
    }

    /** Ask for confirmation before removing a member from the draft. */
    removeMember(detail: DraftInterPostingDetailDto): void {
        if (this.employeeModalMasterId == null || this.employeeModalHasNoteSheet || !this.canDelete) return;
        this.confirmationService.confirm({
            header: 'Remove Member',
            message: `Are you sure you want to remove ${detail.name || 'this member'} from the list?`,
            icon: 'pi pi-exclamation-triangle',
            acceptButtonProps: { label: 'Remove', severity: 'danger' },
            rejectButtonProps: { label: 'Cancel', severity: 'secondary', outlined: true },
            accept: () => this.doRemoveMember(detail)
        });
    }

    /** Remove a member from the draft (only before notesheet). The employee returns to the
     *  "Presently Serving Employees" top list. */
    private doRemoveMember(detail: DraftInterPostingDetailDto): void {
        if (this.employeeModalMasterId == null || this.employeeModalHasNoteSheet) return;
        const masterId = this.employeeModalMasterId;
        this.removingMemberId = detail.id;
        this.postingService.removeDraftMember(masterId, detail.id, true).subscribe({
            next: (res: { statusCode?: number; description?: string }) => {
                this.removingMemberId = null;
                const ok = res?.statusCode === 200;
                this.messageService.add({
                    severity: ok ? 'success' : 'warn',
                    summary: 'Remove',
                    detail: res?.description ?? (ok ? 'Member removed.' : 'Remove failed.')
                });
                if (ok) {
                    // Refresh the modal members, the selectable top list, and the saved drafts.
                    this.postingService.getDraftInterPostingById(masterId).subscribe({
                        next: (data: DraftInterPostingMasterWithDetailsDto) => {
                            this.employeeModalList = data?.details ?? [];
                            if (this.employeeModalList.length === 0) this.showEmployeeModal = false;
                        }
                    });
                    this.loadData();
                    this.loadDraftMasters();
                }
            },
            error: (err: { error?: { description?: string }; message?: string }) => {
                this.removingMemberId = null;
                this.messageService.add({ severity: 'error', summary: 'Remove', detail: err?.error?.description ?? err?.message ?? 'Failed to remove.' });
            }
        });
    }

    formatDateForApi(d: Date | null): string | null {
        if (!d) return null;
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    }

    loadData(): void {
        this.loading = true;
        this.employeeListService.getEmployeesMarkedForInterPosting().subscribe({
            next: (data) => {
                this.list = data ?? [];
                this.loading = false;
            },
            error: (err) => {
                this.messageService.add({ severity: 'error', summary: 'Error', detail: err?.error?.message ?? 'Failed to load marked employees' });
                this.loading = false;
            }
        });
    }

    onAddAll(): void {
        const accessible = this.list.filter((r) => this.isAccessibleMemberType(r.memberTypeId));
        if (accessible.length === 0) {
            this.messageService.add({ severity: 'info', summary: 'Select All', detail: 'No employees available to select.' });
            return;
        }
        this.selectedRows = [...accessible];
        this.messageService.add({ severity: 'success', summary: 'Select All', detail: `${accessible.length} employee(s) selected.` });
    }

    onEditDraft(row: DraftInterPostingMasterDto): void {
        if (!this.canUpdate) return;
        this.loading = true;
        this.postingService.getDraftInterPostingById(row.id).subscribe({
            next: (data: DraftInterPostingMasterWithDetailsDto) => {
                this.editDraft = data;
                this.editDraftId = data.id;
                this.draftPostingListNo = data.draftInterPostingNo ?? '';
                this.draftPostingDate = data.draftInterPostingDate ? this.parseDateFromApi(data.draftInterPostingDate) : null;
                this.editDraftStatus = data.draftInterPostingStatus ?? '';
                this.selectedMemberTypeIds = this.parseMemberTypeIds(data.employeeTypeIds);
                this.prevMemberTypeIds = [...this.selectedMemberTypeIds];
                this.loading = false;
            },
            error: (err: { error?: { description?: string }; message?: string }) => {
                this.loading = false;
                this.messageService.add({
                    severity: 'error',
                    summary: 'Edit',
                    detail: err?.error?.description ?? err?.message ?? 'Failed to load draft.'
                });
            }
        });
    }

    onCancelEdit(): void {
        this.editDraftId = null;
        this.editDraft = null;
        this.editDraftStatus = '';
        this.draftPostingDate = null;
        this.draftPostingListNo = '';
        this.selectedRows = [];
        this.selectedMemberTypeIds = [];
        this.prevMemberTypeIds = [];
        this.loadData();
    }

    parseDateFromApi(value: string): Date | null {
        if (!value?.trim()) return null;
        const d = new Date(value);
        return isNaN(d.getTime()) ? null : d;
    }

    formatDate(value: string | null | undefined): string {
        if (value == null || value === '') return '-';
        try {
            const d = new Date(value);
            return isNaN(d.getTime()) ? String(value) : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
        } catch {
            return String(value);
        }
    }

    getDraftPostingStatusLabel(value: string | null | undefined): string {
        if (value == null || value === '') return '-';
        const opt = this.draftPostingStatusOptions.find((o) => o.value === value);
        return opt?.label ?? value;
    }
}
