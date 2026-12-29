"""Keep completed batches private until scoring finishes."""
from alembic import op
import sqlalchemy as sa

revision = "9034abcde123"
down_revision = "8123abcd9012"


def upgrade():
    op.add_column("attempts", sa.Column("evaluation_progress", sa.JSON(), nullable=True))


def downgrade():
    op.drop_column("attempts", "evaluation_progress")
