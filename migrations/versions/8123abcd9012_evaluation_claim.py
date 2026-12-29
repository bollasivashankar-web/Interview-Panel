"""Track the current evaluation worker and allow stale claims to expire."""
from alembic import op
import sqlalchemy as sa

revision = "8123abcd9012"
down_revision = "6190cea3c4f7"


def upgrade():
    op.add_column("attempts", sa.Column("evaluation_claim", sa.DateTime(timezone=True), nullable=True))


def downgrade():
    op.drop_column("attempts", "evaluation_claim")
