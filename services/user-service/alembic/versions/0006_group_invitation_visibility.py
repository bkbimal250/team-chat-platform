"""Personal group invitation privacy; preserves existing invitation behavior."""

import sqlalchemy as sa
from alembic import op

revision = "0006_group_invitation_visibility"
down_revision = "0005_contact_display_fields"
branch_labels = depends_on = None


def upgrade():
    columns = {
        column["name"]
        for column in sa.inspect(op.get_bind()).get_columns("user_privacy_settings")
    }
    if "group_invitation_visibility" not in columns:
        op.add_column(
            "user_privacy_settings",
            sa.Column(
                "group_invitation_visibility",
                sa.String(20),
                nullable=False,
                server_default="EVERYONE",
            ),
        )


def downgrade():
    op.drop_column("user_privacy_settings", "group_invitation_visibility")
