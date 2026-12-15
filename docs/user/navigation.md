# Navigation

## Purpose

The bar at the bottom of the screen takes you to the main parts of Huxtrix: the home feed, your
bookmarks, a new post, search, and your profile.

## Behavior

- The bar shows five icons, from left to right: Home, Bookmarks, Create, Search, and Profile.
- The icon for the page you are on is brighter than the others.
- Create is the filled pill in the middle. It opens the editor for a new hack.
- When you are signed in, Profile shows your profile picture, or your initials if you have no
  picture. It takes you to your profile. If you have not picked a username yet, it takes you to the
  page where you set one up. When your profile is open, the circle around your picture turns solid.
- When you are signed out, Profile shows a person icon and takes you to sign in. After signing in,
  you come back to the page you were on.
- On a tablet or a wider screen, the bar floats above the bottom of the screen as a rounded pill.

## Decisions

- The bar has icons only, with no words under them. Screen readers still read each one's name.
- Explore is gone from the bar. Use Search to find posts.

## Limits

- Bookmarks and Search do not have their own pages yet.
