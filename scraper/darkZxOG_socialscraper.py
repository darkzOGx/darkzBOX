#!/usr/bin/env python3
"""darkzBOX social discovery. The menu needs only the Python standard library."""

import argparse
import asyncio
import os
import shutil
import sys
import textwrap
from datetime import datetime


def show_menu():
    width = min(60, max(20, shutil.get_terminal_size().columns - 1))
    title = "darkzBOX  /  Social discovery" if width >= 29 else "darkzBOX\nSocial discovery"
    print(f"\n{title}")
    print("-" * min(29, width))
    for key, (label, _) in ACTIONS.items():
        if key in ("1", "3"):
            print("\nFind profiles" if key == "1" else "\nSaved leads")
        print(textwrap.fill(label, width, initial_indent=f"  {key}  ", subsequent_indent="     "))
    print("\n  0  Exit\n")


def run_instagram_dorker():
    from run_dork_discovery import main as ig_dork_main

    asyncio.run(ig_dork_main())


def run_tiktok_dorker():
    from run_tiktok_dork import main as tt_dork_main

    asyncio.run(tt_dork_main())


def run_email_enrichment():
    from run_enrichment import main as enrich_main

    asyncio.run(enrich_main())


def export_and_enrich():
    """Export all leads from both platforms and run enrichment"""
    import csv
    from loguru import logger
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from app.models import Influencer, TikTokInfluencer
    from app.config import settings
    from app.enrichment import EnrichmentEngine

    engine = create_engine(settings.DATABASE_URL)
    Session = sessionmaker(bind=engine)
    session = Session()

    # 1. Export Instagram Leads
    ig_leads = session.query(Influencer).filter(Influencer.email == None).order_by(Influencer.score.desc()).all()
    print(f"\n   Instagram {len(ig_leads)} leads without email")

    # 2. Export TikTok Leads
    tt_leads = session.query(TikTokInfluencer).filter(TikTokInfluencer.email == None).order_by(TikTokInfluencer.score.desc()).all()
    print(f"   TikTok    {len(tt_leads)} leads without email")

    total = len(ig_leads) + len(tt_leads)
    if total == 0:
        print("\n   No missing emails. No CSV was created.")
        session.close()
        return

    print(f"\n   Checking {total} leads...")

    # 3. Run Enrichment
    enricher = EnrichmentEngine()

    async def enrich_all():
        enriched_count = 0

        # Instagram
        for i, lead in enumerate(ig_leads):
            user_data = {
                "username": lead.username,
                "biography": lead.biography,
                "external_url": lead.external_url
            }
            email = await enricher.enrich_user(user_data)
            if email:
                lead.email = email
                lead.email_enriched = True
                enriched_count += 1
                logger.success(f"[IG] @{lead.username} -> {email}")

            if (i + 1) % 10 == 0:
                session.commit()
                print(f"   Instagram  {i+1}/{len(ig_leads)} processed")

            await asyncio.sleep(1)  # Rate limit

        # TikTok
        for i, lead in enumerate(tt_leads):
            user_data = {
                "username": lead.username,
                "biography": lead.biography,
                "external_url": lead.external_url
            }
            email = await enricher.enrich_user(user_data)
            if email:
                lead.email = email
                enriched_count += 1
                logger.success(f"[TT] @{lead.username} -> {email}")

            if (i + 1) % 10 == 0:
                session.commit()
                print(f"   TikTok  {i+1}/{len(tt_leads)} processed")

            await asyncio.sleep(1)

        session.commit()
        return enriched_count

    found = asyncio.run(enrich_all())
    session.close()

    print(f"\n   Found {found} new email addresses.")

    # 4. Export Combined CSV
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    filename = f"combined_leads_{timestamp}.csv"

    session = Session()

    with open(filename, 'w', newline='', encoding='utf-8') as f:
        writer = csv.writer(f)
        writer.writerow(['platform', 'username', 'score', 'email', 'followers', 'bio_snippet'])

        for lead in session.query(Influencer).order_by(Influencer.score.desc()).all():
            bio = (lead.biography or "")[:100].replace('\n', ' ')
            writer.writerow(['instagram', lead.username, lead.score, lead.email, lead.follower_count, bio])

        for lead in session.query(TikTokInfluencer).order_by(TikTokInfluencer.score.desc()).all():
            bio = (lead.biography or "")[:100].replace('\n', ' ')
            writer.writerow(['tiktok', lead.username, lead.score, lead.email, lead.follower_count, bio])

    session.close()
    print(f"   CSV saved to {os.path.abspath(filename)}")


def view_results():
    """Show quick stats dashboard"""

    from sqlalchemy import func
    from app.database import read_session
    from app.models import Influencer, TikTokInfluencer, BlacklistedAccount, TikTokBlacklistedAccount

    with read_session() as session:
        ig_leads = session.query(Influencer).count()
        ig_with_email = session.query(Influencer).filter(func.trim(Influencer.email) != "").count()
        ig_blacklist = session.query(BlacklistedAccount).count()
        tt_leads = session.query(TikTokInfluencer).count()
        tt_with_email = session.query(TikTokInfluencer).filter(func.trim(TikTokInfluencer.email) != "").count()
        tt_blacklist = session.query(TikTokBlacklistedAccount).count()

    for platform, leads, emails, excluded in (
        ("Instagram", ig_leads, ig_with_email, ig_blacklist),
        ("TikTok", tt_leads, tt_with_email, tt_blacklist),
        ("Total", ig_leads + tt_leads, ig_with_email + tt_with_email, ig_blacklist + tt_blacklist),
    ):
        print(f"\n{platform}")
        print(f"  Qualified     {leads:,}")
        print(f"  With email    {emails:,}")
        print(f"  Excluded      {excluded:,}")


# Keep the original numeric shortcuts. Each runner imports its own dependencies.
ACTIONS = {
    "1": ("Search Instagram", run_instagram_dorker),
    "2": ("Search TikTok", run_tiktok_dorker),
    "3": ("Enrich Instagram emails from CSV or database", run_email_enrichment),
    "4": ("Enrich both platforms, export CSV", export_and_enrich),
    "5": ("View lead counts by platform", view_results),
}


def main():
    parser = argparse.ArgumentParser(
        description="Open the darkzBOX social discovery menu.",
        epilog="Opening the menu does not start a search or access the database.",
    )
    parser.parse_args()
    try:
        while True:
            show_menu()
            choice = input("Choose 0-5 > ").strip()
            while choice not in ACTIONS and choice != "0":
                choice = input("Try again (0-5) > ").strip()
            if choice == "0":
                if not sys.stdin.isatty():
                    print()
                return 0

            label, action = ACTIONS[choice]
            print(f"\n{label}\n")
            try:
                action()
            except ModuleNotFoundError as error:
                print(f"Missing Python module '{error.name}'.", file=sys.stderr)
                print("Check the active environment and scraper/README.md.", file=sys.stderr)
            except ImportError:
                print("Check package versions and imports in scraper/README.md.", file=sys.stderr)
            except Exception as error:
                # Provider and database exceptions can contain private values.
                print(f"{label} stopped ({type(error).__name__}).", file=sys.stderr)
                print("Check the scraper configuration and required services.", file=sys.stderr)
    except EOFError:
        print()
        return 0
    except KeyboardInterrupt:
        print("\nInterrupted.")
        return 130


if __name__ == "__main__":
    sys.exit(main())
