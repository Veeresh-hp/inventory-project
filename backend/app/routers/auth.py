from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session, joinedload

from ..auth import create_access_token, get_current_user, hash_password, require_roles, verify_password
from ..config import settings
from ..database import get_db
from ..models import ProductRequest, PurchaseRequest, Role, SalesOrder, User
from ..schemas import (
    AssignManagerPayload,
    ChangePasswordRequest,
    LoginRequest,
    SignupRequest,
    TokenOut,
    UserOut,
    UserStatusPayload,
)
from ..services.audit import log_audit
from ..services.notifications import create_in_app_notification

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


def _get_or_create_role(db: Session, role_name: str) -> Role:
    role = db.query(Role).filter(Role.name == role_name).first()
    if role:
        return role
    if role_name == "pending":
        role = Role(
            name="pending",
            display_name="User",
            description="Registered User — browse catalog, place goods requests, and optionally be promoted to Manager by Boss",
            permissions={"browse_products": True, "request_goods": True},
        )
        db.add(role)
        db.flush()
        return role
    raise HTTPException(status_code=500, detail=f"Role '{role_name}' is not configured")


@router.post("/signup", response_model=TokenOut)
def signup(payload: SignupRequest, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=400, detail="An account with this email already exists")

    pending_role = _get_or_create_role(db, "pending")
    user = User(
        email=email,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        phone=payload.phone.strip() if payload.phone else None,
        department=payload.department.strip() if payload.department else "Operations",
        role_id=pending_role.id,
        is_active=True,
    )
    db.add(user)
    db.flush()

    create_in_app_notification(
        db,
        target_role="boss",
        category="manager_signup",
        title=f"New User Registered: {user.full_name}",
        message=f"{user.email} joined as a User. You can promote them to Manager anytime in Assign Managers.",
        entity_type="user",
        entity_id=user.id,
    )
    log_audit(db, actor=user, action="user_signup", entity_type="user", entity_id=user.id)
    db.commit()

    created = db.query(User).options(joinedload(User.role)).filter(User.id == user.id).first()
    token = create_access_token(created)
    return TokenOut(
        access_token=token,
        auth_mode="supabase_jwt" if settings.supabase_url.strip() else "local_jwt",
        user=UserOut.model_validate(created),
    )


@router.post("/login", response_model=TokenOut)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    user = (
        db.query(User)
        .options(joinedload(User.role))
        .filter(User.email == payload.email.lower().strip())
        .first()
    )
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    if not user.is_active:
        raise HTTPException(status_code=403, detail="User account is deactivated")

    token = create_access_token(user)
    log_audit(db, actor=user, action="user_login", entity_type="user", entity_id=user.id)
    db.commit()

    return TokenOut(
        access_token=token,
        auth_mode="supabase_jwt" if settings.supabase_url.strip() else "local_jwt",
        user=UserOut.model_validate(user),
    )


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return UserOut.model_validate(current_user)


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    current_user.password_hash = hash_password(payload.new_password)
    log_audit(db, actor=current_user, action="password_changed", entity_type="user", entity_id=current_user.id)
    db.commit()
    return {"status": "password_updated"}


@router.get("/managers")
def list_active_managers(
    db: Session = Depends(get_db),
    _current_user: User = Depends(get_current_user),
):
    """Returns active Managers assigned by Boss (used by Boss to choose who receives an order)."""
    managers = (
        db.query(User)
        .join(User.role)
        .filter(Role.name == "admin", User.is_active == True)
        .order_by(User.full_name.asc())
        .all()
    )
    return [
        {
            "id": m.id,
            "full_name": m.full_name,
            "email": m.email,
            "phone": m.phone,
            "department": m.department,
        }
        for m in managers
    ]


@router.get("/users")
def list_accounts_for_boss(
    db: Session = Depends(get_db),
    _boss: User = Depends(require_roles("boss")),
):
    """Boss view of all registered accounts (pending signups + assigned/suspended managers)."""
    users = (
        db.query(User)
        .options(joinedload(User.role))
        .join(User.role)
        .filter(Role.name != "boss")
        .order_by(User.created_at.desc())
        .all()
    )
    result = []
    for u in users:
        assigned_orders = (
            db.query(ProductRequest)
            .filter(
                (ProductRequest.assigned_manager_id == u.id)
                | ((ProductRequest.assigned_manager_id.is_(None)) & (ProductRequest.requested_by_id == u.id))
            )
            .count()
        )
        prs_count = db.query(PurchaseRequest).filter(PurchaseRequest.requested_by_id == u.id).count()
        sales_count = db.query(SalesOrder).filter(SalesOrder.created_by_id == u.id).count()
        result.append(
            {
                "id": u.id,
                "email": u.email,
                "full_name": u.full_name,
                "phone": u.phone,
                "department": u.department,
                "is_active": u.is_active,
                "role_name": u.role.name if u.role else "pending",
                "role_display": u.role.display_name if u.role else "Pending Assignment",
                "created_at": u.created_at,
                "assigned_orders_count": assigned_orders,
                "purchase_requests_count": prs_count,
                "sales_count": sales_count,
            }
        )
    return result


@router.post("/users/{user_id}/assign-manager")
def assign_user_as_manager(
    user_id: int,
    payload: AssignManagerPayload,
    db: Session = Depends(get_db),
    boss: User = Depends(require_roles("boss")),
):
    target = db.query(User).options(joinedload(User.role)).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if target.role and target.role.name == "boss":
        raise HTTPException(status_code=400, detail="Cannot reassign a Boss account")

    manager_role = _get_or_create_role(db, "admin")
    target.role_id = manager_role.id
    target.is_active = payload.is_active
    if payload.department and payload.department.strip():
        target.department = payload.department.strip()

    create_in_app_notification(
        db,
        user_id=target.id,
        category="manager_assigned",
        title="Boss Assigned You as Manager!",
        message=f"{boss.full_name} approved your account and assigned you as a Manager ({target.department or 'Operations'}).",
        entity_type="user",
        entity_id=target.id,
    )
    log_audit(
        db,
        actor=boss,
        action="manager_assigned",
        entity_type="user",
        entity_id=target.id,
        details={"email": target.email, "department": target.department},
    )
    db.commit()
    db.refresh(target)
    return {"status": "assigned", "user_id": target.id, "role": "admin", "full_name": target.full_name}


@router.post("/users/{user_id}/unassign")
def unassign_manager_to_pending(
    user_id: int,
    db: Session = Depends(get_db),
    boss: User = Depends(require_roles("boss")),
):
    target = db.query(User).options(joinedload(User.role)).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if target.role and target.role.name == "boss":
        raise HTTPException(status_code=400, detail="Cannot unassign a Boss account")

    pending_role = _get_or_create_role(db, "pending")
    target.role_id = pending_role.id
    create_in_app_notification(
        db,
        user_id=target.id,
        category="manager_unassigned",
        title="Moved to Standard User Role",
        message=f"{boss.full_name} changed your role back to Standard User.",
        entity_type="user",
        entity_id=target.id,
    )
    log_audit(db, actor=boss, action="manager_unassigned", entity_type="user", entity_id=target.id)
    db.commit()
    return {"status": "unassigned", "user_id": target.id, "role": "pending"}


@router.post("/users/{user_id}/status")
def set_user_active_status(
    user_id: int,
    payload: UserStatusPayload,
    db: Session = Depends(get_db),
    boss: User = Depends(require_roles("boss")),
):
    target = db.query(User).options(joinedload(User.role)).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if target.role and target.role.name == "boss":
        raise HTTPException(status_code=400, detail="Cannot deactivate a Boss account")

    target.is_active = payload.is_active
    log_audit(
        db,
        actor=boss,
        action="user_status_changed",
        entity_type="user",
        entity_id=target.id,
        details={"is_active": payload.is_active},
    )
    db.commit()
    return {"status": "updated", "user_id": target.id, "is_active": target.is_active}
